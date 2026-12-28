"""
Processes the SMK CC0 Roman Empress (Pudicitia, KAS199) binary STL museum scan
into high-detail Binary Format v2 (`public/models/alabaster-figure.bin`) with:
  - Spatial voxel clustering decimation (~120k-145k triangles)
  - 2 gentle passes of vectorized sparse Taubin smoothing
  - Per-triangle winding consistency fix + area-weighted smooth normals (NaN-free)
  - Multi-scale cKDTree hemisphere AO + mean curvature cavity vertex colors (linear RGB)
  - Smooth cylindrical UVs
  - Surface-matched placement anchors + non-clipping helical orbital ribbon (`src/three/sculptureMeta.json`)
  - 4-panel high-resolution diagnostic render (`/tmp/roman_statue_hd_check.png`)
"""

import json
import math
import os
import struct
import sys
import time
import warnings
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import sparse
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
STL_PATH = sys.argv[1] if len(sys.argv) > 1 else '/tmp/roman_statue_raw.stl'
BIN_OUT = os.path.join(ROOT, 'public/models/alabaster-figure.bin')
META_OUT = os.path.join(ROOT, 'src/three/sculptureMeta.json')
PREVIEW_OUT = '/tmp/roman_statue_hd_check.png'

EXTRA_YAW_DEG = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
UP_AXIS = sys.argv[3] if len(sys.argv) > 3 else 'z'

# Binary Format v2 magic ("TBH2" as little-endian uint32)
TBH2_MAGIC = 0x54424832
TARGET_HEIGHT = 1.74
REST_Y = 0.002
TARGET_TRIS = 140_000
MIN_TRIS = 120_000
MAX_TRIS = 145_000
MAX_BIN_BYTES = 6 * 1024 * 1024

# Warm classical Carrara marble sRGB ramp stops
RAMP_STOPS_AO = np.array([0.18, 0.62, 1.00], dtype=np.float64)
RAMP_STOPS_SRGB = np.array([
    [0x76, 0x66, 0x5B],  # deepest recesses: rich antique warm stone shadow
    [0xDF, 0xD6, 0xCD],  # mid tones
    [0xFF, 0xFD, 0xF9],  # raised crests
], dtype=np.float64) / 255.0


def load_stl(path):
    with open(path, 'rb') as f:
        f.read(80)
        count_bytes = f.read(4)
        if len(count_bytes) < 4:
            raise ValueError('Invalid STL file header')
        tri_count = struct.unpack('<I', count_bytes)[0]
        file_size = os.path.getsize(path)
        expected = 84 + tri_count * 50
        if expected != file_size:
            raise ValueError(f'Expected binary STL size {expected}, got {file_size}')
        print(f'Binary STL: {tri_count:,} triangles ({file_size / (1024 * 1024):.2f} MB)')
        dtype = np.dtype([
            ('normal', '<f4', (3,)),
            ('v0', '<f4', (3,)),
            ('v1', '<f4', (3,)),
            ('v2', '<f4', (3,)),
            ('attr', '<u2'),
        ])
        data = np.fromfile(f, dtype=dtype, count=tri_count)
        tris = np.stack([data['v0'], data['v1'], data['v2']], axis=1).astype(np.float64)
    if not np.all(np.isfinite(tris)):
        finite_mask = np.all(np.isfinite(tris), axis=(1, 2))
        dropped = int(np.sum(~finite_mask))
        print(f'  Dropped {dropped:,} non-finite raw triangles')
        tris = tris[finite_mask]
    return tris


def orient_and_normalize(tris, up_axis='z', extra_yaw_deg=0.0, target_height=TARGET_HEIGHT, rest_y=REST_Y):
    pts = tris.reshape(-1, 3)
    spans = pts.max(axis=0) - pts.min(axis=0)
    print(f'Raw spans (x, y, z): {spans.round(4)}')

    if up_axis == 'auto':
        tallest = int(np.argmax(spans))
        up_axis = ['x', 'y', 'z'][tallest]
    print(f'Up axis: {up_axis}')

    if up_axis == 'z':
        # Z-up -> Y-up: (x, y, z) -> (x, z, -y)
        out = np.empty_like(tris)
        out[:, :, 0] = tris[:, :, 0]
        out[:, :, 1] = tris[:, :, 2]
        out[:, :, 2] = -tris[:, :, 1]
        tris = out
    elif up_axis == '-z':
        out = np.empty_like(tris)
        out[:, :, 0] = tris[:, :, 0]
        out[:, :, 1] = -tris[:, :, 2]
        out[:, :, 2] = tris[:, :, 1]
        tris = out
    elif up_axis == 'x':
        out = np.empty_like(tris)
        out[:, :, 0] = -tris[:, :, 1]
        out[:, :, 1] = tris[:, :, 0]
        out[:, :, 2] = tris[:, :, 2]
        tris = out

    if abs(extra_yaw_deg) > 1e-4:
        rad = math.radians(extra_yaw_deg)
        c, s = math.cos(rad), math.sin(rad)
        x = tris[:, :, 0].copy()
        z = tris[:, :, 2].copy()
        tris[:, :, 0] = x * c + z * s
        tris[:, :, 2] = -x * s + z * c

    pts = tris.reshape(-1, 3)
    bmin = pts.min(axis=0)
    bmax = pts.max(axis=0)
    height = float(bmax[1] - bmin[1])
    if height < 1e-9:
        raise ValueError('Degenerate statue height')
    scale = target_height / height

    cx = float(0.5 * (bmin[0] + bmax[0]))
    cz = float(0.5 * (bmin[2] + bmax[2]))

    tris[:, :, 0] = (tris[:, :, 0] - cx) * scale
    tris[:, :, 1] = (tris[:, :, 1] - bmin[1]) * scale + rest_y
    tris[:, :, 2] = (tris[:, :, 2] - cz) * scale

    pts = tris.reshape(-1, 3)
    print(f'Normalized bbox min={pts.min(axis=0).round(4)}, max={pts.max(axis=0).round(4)}')
    return tris


def compact_mesh(verts, idx):
    used = np.unique(idx)
    remap = np.full(len(verts), -1, dtype=np.int64)
    remap[used] = np.arange(len(used), dtype=np.int64)
    return verts[used], remap[idx]


def drop_degenerate_tris(verts, idx, area_eps=1e-12):
    v0 = verts[idx[:, 0]]
    v1 = verts[idx[:, 1]]
    v2 = verts[idx[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    mag2 = np.sum(fn * fn, axis=1)
    keep = np.isfinite(mag2) & (mag2 > area_eps * area_eps)
    dropped = int(np.sum(~keep))
    if dropped:
        print(f'  Dropped {dropped:,} zero-area/degenerate triangles')
        idx = idx[keep]
        verts, idx = compact_mesh(verts, idx)
    return verts, idx


def cluster_decimate(tris, target_tris=TARGET_TRIS):
    pts = tris.reshape(-1, 3)
    bmin = pts.min(axis=0)
    bmax = pts.max(axis=0)
    spans = bmax - bmin

    lo, hi = 0.0035, 0.0150
    best_verts, best_idx, best_cell = None, None, None
    best_in_range = None

    for step in range(14):
        cell = 0.5 * (lo + hi)
        q = np.floor((pts - bmin) / cell).astype(np.int64)
        ny = int(math.floor(spans[1] / cell)) + 2
        nz = int(math.floor(spans[2] / cell)) + 2
        keys = q[:, 0] * (ny * nz) + q[:, 1] * nz + q[:, 2]
        uniq, inv = np.unique(keys, return_inverse=True)
        n_v = len(uniq)
        tri_idx = inv.reshape(-1, 3)

        # Drop degenerate triangles formed inside the same voxel cluster
        valid = (
            (tri_idx[:, 0] != tri_idx[:, 1])
            & (tri_idx[:, 1] != tri_idx[:, 2])
            & (tri_idx[:, 0] != tri_idx[:, 2])
        )
        tri_idx = tri_idx[valid]

        # Drop duplicate unordered triangles using fast 1D uint64/int64 key when safe
        sorted_idx = np.sort(tri_idx, axis=1)
        stride = np.int64(n_v + 1)
        if n_v < 1_500_000:
            tkeys = (
                sorted_idx[:, 0].astype(np.int64) * (stride * stride)
                + sorted_idx[:, 1].astype(np.int64) * stride
                + sorted_idx[:, 2].astype(np.int64)
            )
            _, uniq_tri_pos = np.unique(tkeys, return_index=True)
        else:
            _, uniq_tri_pos = np.unique(sorted_idx, axis=0, return_index=True)
        tri_idx = tri_idx[np.sort(uniq_tri_pos)]
        t_cnt = len(tri_idx)
        print(f'  decimate step {step + 1:2d}: cell={cell:.5f} -> {n_v:,} verts, {t_cnt:,} tris')

        cand = None
        if best_verts is None or abs(t_cnt - target_tris) < abs(len(best_idx) - target_tris):
            verts = np.zeros((n_v, 3), dtype=np.float64)
            counts = np.bincount(inv, minlength=n_v).astype(np.float64)
            safe_counts = np.maximum(counts, 1.0)
            for c in range(3):
                verts[:, c] = np.bincount(inv, weights=pts[:, c], minlength=n_v) / safe_counts
            cand = (verts, tri_idx, cell)
            best_verts, best_idx, best_cell = cand

        if MIN_TRIS <= t_cnt <= MAX_TRIS:
            if cand is None:
                verts = np.zeros((n_v, 3), dtype=np.float64)
                counts = np.bincount(inv, minlength=n_v).astype(np.float64)
                safe_counts = np.maximum(counts, 1.0)
                for c in range(3):
                    verts[:, c] = np.bincount(inv, weights=pts[:, c], minlength=n_v) / safe_counts
                cand = (verts, tri_idx, cell)
            if best_in_range is None or abs(t_cnt - target_tris) < abs(len(best_in_range[1]) - target_tris):
                best_in_range = cand
            if abs(t_cnt - target_tris) <= 4_500:
                break

        if t_cnt > target_tris:
            lo = cell
        else:
            hi = cell

    if best_in_range is not None:
        best_verts, best_idx, best_cell = best_in_range

    verts, idx = compact_mesh(best_verts, best_idx)
    verts, idx = drop_degenerate_tris(verts, idx)
    print(f'Selected cell={best_cell:.5f} -> {len(verts):,} verts, {len(idx):,} tris')
    return verts, idx


def build_uniform_weight_matrix(n_verts, idx):
    i0, i1, i2 = idx[:, 0], idx[:, 1], idx[:, 2]
    rows = np.concatenate([i0, i1, i2, i1, i2, i0])
    cols = np.concatenate([i1, i2, i0, i0, i1, i2])
    data = np.ones(rows.shape[0], dtype=np.float64)
    adj = sparse.coo_matrix((data, (rows, cols)), shape=(n_verts, n_verts)).tocsr()
    adj.setdiag(0.0)
    adj.eliminate_zeros()
    adj.data[:] = 1.0  # unweighted unique neighbor graph

    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.zeros_like(deg)
    has_nbr = deg > 0
    inv_deg[has_nbr] = 1.0 / deg[has_nbr]
    W = sparse.diags(inv_deg) @ adj
    return W, has_nbr


def taubin_smooth(verts, W, has_nbr, passes=2, lam=0.36, mu=-0.38):
    v = verts.astype(np.float64).copy()
    mask = has_nbr[:, None]
    for p in range(passes):
        avg1 = W @ v
        v = np.where(mask, v + lam * (avg1 - v), v)
        avg2 = W @ v
        v = np.where(mask, v + mu * (avg2 - v), v)
    # Re-seat base cleanly on REST_Y and keep X/Z centered
    y_min = float(v[:, 1].min())
    shift_y = REST_Y - y_min
    v[:, 1] += shift_y
    cx = float(0.5 * (v[:, 0].min() + v[:, 0].max()))
    cz = float(0.5 * (v[:, 2].min() + v[:, 2].max()))
    v[:, 0] -= cx
    v[:, 2] -= cz
    print(f'Taubin smoothed ({passes} passes, lambda={lam}, mu={mu}); y-reseat={shift_y:+.5f}, xz-recenter=({-cx:+.5f}, {-cz:+.5f})')
    return v


def normalize_vectors(vecs, fallback):
    lens = np.linalg.norm(vecs, axis=1)
    good = np.isfinite(lens) & (lens > 1e-10)
    out = np.empty_like(vecs, dtype=np.float64)
    out[good] = vecs[good] / lens[good, None]
    if not np.all(good):
        fb = fallback[~good]
        fb_len = np.linalg.norm(fb, axis=1)
        fb_good = np.isfinite(fb_len) & (fb_len > 1e-10)
        fixed = np.tile(np.array([0.0, 1.0, 0.0]), (fb.shape[0], 1))
        fixed[fb_good] = fb[fb_good] / fb_len[fb_good, None]
        out[~good] = fixed
    return out


def compute_smooth_normals(verts, idx):
    v0 = verts[idx[:, 0]]
    v1 = verts[idx[:, 1]]
    v2 = verts[idx[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(verts, dtype=np.float64)
    np.add.at(vn, idx[:, 0], fn)
    np.add.at(vn, idx[:, 1], fn)
    np.add.at(vn, idx[:, 2], fn)
    center = np.array([0.0, float(0.5 * (verts[:, 1].min() + verts[:, 1].max())), 0.0])
    vn = normalize_vectors(vn, verts - center)
    return vn, fn


def fix_winding_and_normals(verts, idx):
    center = np.array([0.0, float(0.5 * (verts[:, 1].min() + verts[:, 1].max())), 0.0])
    radial = verts - center

    # 1. Global outward orientation check
    vn, fn = compute_smooth_normals(verts, idx)
    radial_dot = float(np.mean(np.sum(radial * vn, axis=1)))
    if radial_dot < 0.0:
        print(f'Global radial dot negative ({radial_dot:.5f}); flipping all triangles')
        idx = idx[:, [0, 2, 1]].copy()
        vn, fn = compute_smooth_normals(verts, idx)

    # 2. Per-triangle winding consistency check vs average of its 3 vertex normals
    avn = vn[idx[:, 0]] + vn[idx[:, 1]] + vn[idx[:, 2]]
    dots = np.sum(fn * avn, axis=1)
    flip_mask = dots < 0.0
    n_flipped = int(np.sum(flip_mask))
    if n_flipped > 0:
        idx = idx.copy()
        tmp = idx[flip_mask, 1].copy()
        idx[flip_mask, 1] = idx[flip_mask, 2]
        idx[flip_mask, 2] = tmp
        print(f'Per-triangle winding fix: flipped {n_flipped:,} / {len(idx):,} triangles ({100.0 * n_flipped / len(idx):.2f}%)')
    else:
        print('Per-triangle winding fix: 0 triangles needed flipping')

    # 3. Recompute area-weighted smooth normals once more and confirm outward radial dot > 0
    vn, _ = compute_smooth_normals(verts, idx)
    radial_dot_final = float(np.mean(np.sum(radial * vn, axis=1)))
    if radial_dot_final < 0.0:
        print(f'Final radial dot negative ({radial_dot_final:.5f}); flipping globally')
        idx = idx[:, [0, 2, 1]].copy()
        vn = -vn
        radial_dot_final = -radial_dot_final

    # Verify NaN/Inf freedom
    assert np.all(np.isfinite(verts)), 'Non-finite vertices detected'
    assert np.all(np.isfinite(vn)), 'Non-finite normals detected'
    n_norms = np.linalg.norm(vn, axis=1)
    print(f'Normals OK: mean radial dot={radial_dot_final:.5f}, |n| in [{n_norms.min():.5f}, {n_norms.max():.5f}]')
    return idx, vn


def grid_subsample(verts, cell_size):
    """Deterministic grid-representative subsample so macro AO queries cover full radius evenly."""
    bmin = verts.min(axis=0)
    spans = verts.max(axis=0) - bmin
    q = np.floor((verts - bmin) / cell_size).astype(np.int64)
    ny = int(math.floor(spans[1] / cell_size)) + 2
    nz = int(math.floor(spans[2] / cell_size)) + 2
    keys = q[:, 0] * (ny * nz) + q[:, 1] * nz + q[:, 2]
    uniq, inv = np.unique(keys, return_inverse=True)
    n_s = len(uniq)
    pts = np.zeros((n_s, 3), dtype=np.float64)
    counts = np.maximum(np.bincount(inv, minlength=n_s).astype(np.float64), 1.0)
    for c in range(3):
        pts[:, c] = np.bincount(inv, weights=verts[:, c], minlength=n_s) / counts
    return pts


def compute_hemisphere_ao_scale(verts, norms, sample_pts, radius, k, cos_bias=0.03, chunk_size=12_000):
    """Batched cKDTree hemisphere occlusion at one spatial scale."""
    tree = cKDTree(sample_pts)
    n_v = len(verts)
    k_query = min(k + 1, len(sample_pts))
    occ_out = np.zeros(n_v, dtype=np.float64)
    sigma2 = 2.0 * (radius * 0.85) ** 2

    for start in range(0, n_v, chunk_size):
        end = min(start + chunk_size, n_v)
        p = verts[start:end]          # (B, 3)
        n = norms[start:end]          # (B, 3)
        dists, nbr_idx = tree.query(p, k=k_query, workers=-1)
        if k_query == 1:
            dists = dists[:, None]
            nbr_idx = nbr_idx[:, None]

        nbrs = sample_pts[nbr_idx]    # (B, K, 3)
        diff = nbrs - p[:, None, :]   # (B, K, 3)
        valid = dists > 1e-6
        safe_d = np.where(valid, dists, 1.0)

        # Outward-normal hemisphere cosine: neighbors in front of tangent plane occlude sky
        cos_theta = np.sum(diff * n[:, None, :], axis=2) / safe_d
        # Gaussian radial falloff keeps sampling anchored to target scale without hard ring edges
        w = np.where(valid, np.exp(-(dists * dists) / sigma2), 0.0)
        # Mild cutoff at 2.4 * radius to ignore far-away disconnected regions
        w = np.where(dists <= radius * 2.4, w, 0.0)
        occ_raw = np.maximum(0.0, cos_theta - cos_bias)

        # Blend distance-weighted mean + slight peak sensitivity so deep crevices read cleanly
        w_sum = np.sum(w, axis=1)
        mean_occ = np.where(w_sum > 1e-8, np.sum(occ_raw * w, axis=1) / np.maximum(w_sum, 1e-8), 0.0)
        occ_out[start:end] = np.clip(mean_occ, 0.0, 1.0)

    return occ_out


def bake_ao_and_cavity(verts, norms, W, has_nbr):
    t0 = time.time()
    # Build evenly distributed point sets so mid (0.048) & macro (0.130) radii actually probe full neighborhoods
    mid_pts = grid_subsample(verts, cell_size=0.017)
    macro_pts = grid_subsample(verts, cell_size=0.032)
    print(
        f'AO query sets: fine={len(verts):,} (r=0.015), '
        f'mid={len(mid_pts):,} (r=0.048), macro={len(macro_pts):,} (r=0.130)'
    )

    occ_fine = compute_hemisphere_ao_scale(verts, norms, verts, radius=0.015, k=12, cos_bias=0.035)
    occ_mid = compute_hemisphere_ao_scale(verts, norms, mid_pts, radius=0.048, k=18, cos_bias=0.025)
    occ_macro = compute_hemisphere_ao_scale(verts, norms, macro_pts, radius=0.130, k=24, cos_bias=0.02)

    print(
        f'  Raw occ (p50/p95): fine=({np.median(occ_fine):.4f}/{np.percentile(occ_fine, 95):.4f}), '
        f'mid=({np.median(occ_mid):.4f}/{np.percentile(occ_mid, 95):.4f}), '
        f'macro=({np.median(occ_macro):.4f}/{np.percentile(occ_macro, 95):.4f})'
    )

    # Combine multi-scale occlusion into [0..1] openness (1 = exposed crest, 0 = deeply occluded recess)
    occ_blend = 0.32 * occ_fine + 0.34 * occ_mid + 0.34 * occ_macro
    ao_hemi = np.clip(1.0 - np.clip(occ_blend * 2.85, 0.0, 0.84), 0.16, 1.0)

    # Mean curvature cavity term: dot(n, avgNeighborPos - pos)
    # > 0 means concave recess (eye socket, lip line, pleat valley, under-chin) -> DARKEN
    # < 0 means convex crest (nose bridge, cheekbone, diadem peak, pleat ridge) -> BRIGHTEN
    avg1 = W @ verts
    avg2 = W @ avg1
    lap1 = np.where(has_nbr[:, None], avg1 - verts, 0.0)
    lap2 = np.where(has_nbr[:, None], avg2 - verts, 0.0)
    curv_fine = np.sum(norms * lap1, axis=1)
    curv_broad = np.sum(norms * lap2, axis=1)
    cav_fine = np.tanh(curv_fine / 0.0022)
    cav_broad = np.tanh(curv_broad / 0.0042)
    cavity = 0.45 * cav_fine + 0.55 * cav_broad

    # Map cleanly so mid-tone marble sits near ~0.68 (#DFD6CD-#E8E0D8), deep recesses ~0.18 (#76665B), crests ~1.0 (#FFFDF9)
    ao = 0.84 * ao_hemi - np.where(cavity >= 0.0, cavity * 0.25, cavity * 0.18)
    # Gentle topology-aware smoothing pass to remove micro photogrammetry pitting while keeping carved edges crisp
    ao_smooth = np.where(has_nbr, 0.62 * ao + 0.38 * (W @ ao), ao)
    ao_final = np.clip(ao_smooth, 0.0, 1.0)
    assert np.all(np.isfinite(ao_final)), 'Non-finite AO values detected'
    print(
        f'  ao_hemi (p05/p50/p95)=({np.percentile(ao_hemi, 5):.3f}/{np.median(ao_hemi):.3f}/{np.percentile(ao_hemi, 95):.3f}), '
        f'cavity (p05/p50/p95)=({np.percentile(cavity, 5):.3f}/{np.median(cavity):.3f}/{np.percentile(cavity, 95):.3f})'
    )

    # Apply warm classical Carrara marble sRGB ramp
    srgb = np.empty((len(verts), 3), dtype=np.float64)
    for c in range(3):
        srgb[:, c] = np.interp(ao_final, RAMP_STOPS_AO, RAMP_STOPS_SRGB[:, c])
    srgb = np.clip(srgb, 0.0, 1.0)

    # Convert sRGB -> linear for Three.js BufferAttribute('color')
    colors_lin = np.power(srgb, 2.2)
    assert np.all(np.isfinite(colors_lin)), 'Non-finite linear vertex colors detected'

    elapsed = time.time() - t0
    print(
        f'AO/cavity bake completed in {elapsed:.2f}s | '
        f'AO min={ao_final.min():.4f}, p05={np.percentile(ao_final, 5):.4f}, '
        f'median={np.median(ao_final):.4f}, p95={np.percentile(ao_final, 95):.4f}, max={ao_final.max():.4f}'
    )
    return ao_final, srgb, colors_lin


def compute_cylindrical_uvs(verts):
    u = np.arctan2(verts[:, 0], verts[:, 2]) / (2.0 * np.pi) + 0.5
    y_min = float(verts[:, 1].min())
    y_max = float(verts[:, 1].max())
    v = (verts[:, 1] - y_min) / max(y_max - y_min, 1e-8)
    uvs = np.stack([np.clip(u, 0.0, 1.0), np.clip(v, 0.0, 1.0)], axis=1)
    assert np.all(np.isfinite(uvs)), 'Non-finite UVs detected'
    return uvs


def rasterize_panel(
    verts,
    norms,
    srgb,
    idx,
    width,
    height,
    yaw_deg=0.0,
    pitch_deg=0.0,
    y_min_view=0.0,
    y_max_view=1.76,
    bg=(238, 232, 224),
    x_center=0.0,
    zoom_margin=0.04,
):
    """Exact z-buffered barycentric triangle rasterizer with vertex-color AO + directional shading."""
    yaw = math.radians(-yaw_deg)
    cy, sy = math.cos(yaw), math.sin(yaw)
    px = verts[:, 0] * cy + verts[:, 2] * sy
    py = verts[:, 1]
    pz = -verts[:, 0] * sy + verts[:, 2] * cy

    nx = norms[:, 0] * cy + norms[:, 2] * sy
    ny = norms[:, 1]
    nz = -norms[:, 0] * sy + norms[:, 2] * cy

    if abs(pitch_deg) > 1e-4:
        pit = math.radians(pitch_deg)
        cp, sp = math.cos(pit), math.sin(pit)
        y_pivot = 0.5 * (y_min_view + y_max_view)
        dy = py - y_pivot
        py = y_pivot + dy * cp - pz * sp
        pz = dy * sp + pz * cp
        ny2 = ny * cp - nz * sp
        nz = ny * sp + nz * cp
        ny = ny2

    # Key + soft fill + subtle warm rim lighting (camera-space directional)
    key = np.array([0.48, 0.44, 0.76], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([-0.62, 0.28, 0.58], dtype=np.float64)
    fill /= np.linalg.norm(fill)

    ndotl_key = np.maximum(0.0, nx * key[0] + ny * key[1] + nz * key[2])
    ndotl_fill = np.maximum(0.0, nx * fill[0] + ny * fill[1] + nz * fill[2])
    rim = np.power(np.maximum(0.0, 1.0 - np.abs(nz)), 2.2) * np.maximum(0.0, ny * 0.4 + 0.6)

    # Half-vector subtle marble sheen
    h_vec = key + np.array([0.0, 0.0, 1.0])
    h_vec /= np.linalg.norm(h_vec)
    spec = np.power(np.maximum(0.0, nx * h_vec[0] + ny * h_vec[1] + nz * h_vec[2]), 22.0) * 0.14

    light = 0.36 + 0.52 * ndotl_key + 0.16 * ndotl_fill + 0.08 * rim
    lit = np.clip(srgb * light[:, None] + spec[:, None] * 0.75 * np.array([1.0, 0.98, 0.95]), 0.0, 1.0)

    # Orthographic framing
    span_y = (y_max_view - y_min_view) * (1.0 + 2.0 * zoom_margin)
    scale = (height - 48) / span_y
    y_mid = 0.5 * (y_min_view + y_max_view)
    sx = (px - x_center) * scale + width * 0.5
    sy_px = height * 0.5 + 10.0 - (py - y_mid) * scale

    # Back-face cull triangles clearly facing away, keeping grazing silhouette intact
    i0, i1, i2 = idx[:, 0], idx[:, 1], idx[:, 2]
    ax, ay, az = sx[i0], sy_px[i0], pz[i0]
    bx, by, bz = sx[i1], sy_px[i1], pz[i1]
    cx, cy_p, cz = sx[i2], sy_px[i2], pz[i2]

    # Signed screen area (note y goes downward, so front-facing CCW in Y-up has negative screen area)
    tri_area2 = (bx - ax) * (cy_p - ay) - (by - ay) * (cx - ax)
    min_x = np.minimum(np.minimum(ax, bx), cx)
    max_x = np.maximum(np.maximum(ax, bx), cx)
    min_y = np.minimum(np.minimum(ay, by), cy_p)
    max_y = np.maximum(np.maximum(ay, by), cy_p)

    vis = (
        (tri_area2 <= 1e-4)
        & (max_x >= 0)
        & (min_x < width)
        & (max_y >= 0)
        & (min_y < height)
    )
    v_idx = np.nonzero(vis)[0]

    zbuf = np.full((height, width), -1e9, dtype=np.float32)
    img = np.empty((height, width, 3), dtype=np.uint8)
    img[:, :] = bg

    # Fast exact barycentric rasterization using bounding-box sizes
    ix0 = np.clip(np.floor(min_x[v_idx]).astype(np.int32), 0, width - 1)
    ix1 = np.clip(np.ceil(max_x[v_idx]).astype(np.int32), 0, width - 1)
    iy0 = np.clip(np.floor(min_y[v_idx]).astype(np.int32), 0, height - 1)
    iy1 = np.clip(np.ceil(max_y[v_idx]).astype(np.int32), 0, height - 1)

    # First splat triangle vertices + centroids for guaranteed sub-pixel coverage
    tri_z = (az[v_idx] + bz[v_idx] + cz[v_idx]) / 3.0
    sub_bary = [
        (1.0, 0.0, 0.0),
        (0.0, 1.0, 0.0),
        (0.0, 0.0, 1.0),
        (0.5, 0.5, 0.0),
        (0.0, 0.5, 0.5),
        (0.5, 0.0, 0.5),
        (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0),
    ]
    ti0, ti1, ti2 = i0[v_idx], i1[v_idx], i2[v_idx]
    for w0, w1, w2 in sub_bary:
        uu = np.rint(w0 * sx[ti0] + w1 * sx[ti1] + w2 * sx[ti2]).astype(np.int32)
        vv = np.rint(w0 * sy_px[ti0] + w1 * sy_px[ti1] + w2 * sy_px[ti2]).astype(np.int32)
        zz = (w0 * pz[ti0] + w1 * pz[ti1] + w2 * pz[ti2]).astype(np.float32)
        inside = (uu >= 0) & (uu < width) & (vv >= 0) & (vv < height)
        uu, vv, zz = uu[inside], vv[inside], zz[inside]
        cc = (w0 * lit[ti0[inside]] + w1 * lit[ti1[inside]] + w2 * lit[ti2[inside]])
        order = np.argsort(zz)
        uu, vv, zz, cc = uu[order], vv[order], zz[order], cc[order]
        # Keep only frontmost via zbuf
        higher = zz >= zbuf[vv, uu]
        zbuf[vv[higher], uu[higher]] = zz[higher]
        img[vv[higher], uu[higher]] = np.clip(cc[higher] * 255.0 + 0.5, 0, 255).astype(np.uint8)

    # Exact per-pixel scanline fill for all triangles wider than 1px so close-ups are razor-smooth
    bw = ix1 - ix0
    bh = iy1 - iy0
    large = np.nonzero((bw >= 1) & (bh >= 1))[0]
    if large.size > 0:
        for k in large:
            g = v_idx[k]
            denom = tri_area2[g]
            if abs(denom) < 1e-6:
                continue
            x0, y0, z0 = ax[g], ay[g], az[g]
            x1, y1, z1 = bx[g], by[g], bz[g]
            x2, y2, z2 = cx[g], cy_p[g], cz[g]
            xs = np.arange(ix0[k], ix1[k] + 1, dtype=np.float64)
            ys = np.arange(iy0[k], iy1[k] + 1, dtype=np.float64)
            gx, gy = np.meshgrid(xs, ys)
            w0 = ((x1 - gx) * (y2 - gy) - (y1 - gy) * (x2 - gx)) / denom
            w1 = ((x2 - gx) * (y0 - gy) - (y2 - gy) * (x0 - gx)) / denom
            w2 = 1.0 - w0 - w1
            m = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
            if not np.any(m):
                continue
            py_i = gy[m].astype(np.int32)
            px_i = gx[m].astype(np.int32)
            pz_i = (w0[m] * z0 + w1[m] * z1 + w2[m] * z2).astype(np.float32)
            front = pz_i > zbuf[py_i, px_i]
            if not np.any(front):
                continue
            py_i = py_i[front]
            px_i = px_i[front]
            zbuf[py_i, px_i] = pz_i[front]
            c0 = lit[i0[g]]
            c1 = lit[i1[g]]
            c2 = lit[i2[g]]
            col = (
                w0[m][front, None] * c0
                + w1[m][front, None] * c1
                + w2[m][front, None] * c2
            )
            img[py_i, px_i] = np.clip(col * 255.0 + 0.5, 0, 255).astype(np.uint8)

    return img


def render_4panel_hd(verts, norms, srgb, idx, out_path):
    t0 = time.time()
    pw, ph = 520, 720
    canvas = Image.new('RGB', (pw * 4, ph), (238, 232, 224))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 18)
    except Exception:
        font = ImageFont.load_default()

    panels = [
        ('FRONT (+Z)', dict(yaw_deg=0.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0)),
        ('BACK (-Z)', dict(yaw_deg=180.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0)),
        ('3/4 RIGHT', dict(yaw_deg=38.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0)),
        ('CLOSE-UP: FACE, CROWN & CHEST', dict(yaw_deg=8.0, pitch_deg=-3.0, y_min_view=1.18, y_max_view=1.75, x_center=0.0)),
    ]

    for i, (label, kwargs) in enumerate(panels):
        arr = rasterize_panel(verts, norms, srgb, idx, pw, ph, **kwargs)
        canvas.paste(Image.fromarray(arr), (i * pw, 0))
        tx, ty = i * pw + 16, 14
        bbox = draw.textbbox((tx, ty), label, font=font)
        draw.rectangle([bbox[0] - 8, bbox[1] - 5, bbox[2] + 8, bbox[3] + 5], fill=(38, 33, 29))
        draw.text((tx, ty), label, fill=(248, 242, 234), font=font)
        if i > 0:
            draw.line([(i * pw, 0), (i * pw, ph)], fill=(208, 198, 186), width=2)

    canvas.save(out_path)
    print(f'Saved HD 4-panel preview ({pw * 4}x{ph}) to {out_path} in {time.time() - t0:.2f}s')


def find_surface_anchor(verts, norms, target_pt, desired_dir, min_align=0.35):
    """Find best surface vertex matching target height/side + outward normal alignment."""
    d = np.array(desired_dir, dtype=np.float64)
    d /= np.linalg.norm(d)
    t = np.array(target_pt, dtype=np.float64)
    align = np.sum(norms * d[None, :], axis=1)
    mask = align > min_align
    if not np.any(mask):
        mask = align > 0.0
    vm = verts[mask]
    nm = norms[mask]
    am = align[mask]
    dists = np.linalg.norm(vm - t, axis=1)
    # Weight distance strongly while preferring clean outward normals
    score = dists + (1.0 - am) * 0.075
    best = int(np.argmin(score))
    pos = vm[best]
    norm = nm[best] / max(float(np.linalg.norm(nm[best])), 1e-12)
    return {
        'position': [round(float(pos[0]), 5), round(float(pos[1]), 5), round(float(pos[2]), 5)],
        'normal': [round(float(norm[0]), 5), round(float(norm[1]), 5), round(float(norm[2]), 5)],
    }


def build_anchors_and_ribbon(verts, norms):
    # Surface-matched placement anchors around the draped Roman Empress (Pudicitia)
    anchors = {
        'spine': {
            **find_surface_anchor(verts, norms, [0.0, 1.24, -0.25], [0.0, 0.08, -1.0]),
            'preferredYaw': round(math.pi, 4),
            'cameraHeight': 1.24,
            'cameraDistance': 1.65,
        },
        'forearm-botanical': {
            **find_surface_anchor(verts, norms, [0.14, 1.04, 0.22], [0.50, 0.10, 0.86]),
            'preferredYaw': -0.45,
            'cameraHeight': 1.06,
            'cameraDistance': 1.62,
        },
        'forearm-keepsake': {
            **find_surface_anchor(verts, norms, [-0.19, 1.09, 0.20], [-0.52, 0.08, 0.85]),
            'preferredYaw': 0.48,
            'cameraHeight': 1.08,
            'cameraDistance': 1.62,
        },
        'wrist': {
            **find_surface_anchor(verts, norms, [0.13, 1.20, 0.18], [0.42, 0.18, 0.89]),
            'preferredYaw': -0.35,
            'cameraHeight': 1.24,
            'cameraDistance': 1.48,
        },
        'thigh': {
            **find_surface_anchor(verts, norms, [-0.24, 0.68, 0.12], [-0.82, 0.05, 0.57]),
            'preferredYaw': 0.92,
            'cameraHeight': 0.68,
            'cameraDistance': 1.68,
        },
        'lower-leg': {
            **find_surface_anchor(verts, norms, [0.19, 0.34, 0.15], [0.66, 0.05, 0.75]),
            'preferredYaw': -0.62,
            'cameraHeight': 0.38,
            'cameraDistance': 1.68,
        },
    }

    # Build wide non-clipping helical orbital ink ribbon (clearance >= 0.085 outside max silhouette radius at each height)
    ribbon_pts = []
    steps = 48
    min_radial_clearance = 1e9
    for i in range(steps):
        t = i / (steps - 1)
        y = 1.56 - t * 1.32  # 1.56 down to 0.24
        angle = math.pi * 0.92 + t * math.pi * 2.15
        band = np.abs(verts[:, 1] - y) < 0.085
        max_r = float(np.max(np.hypot(verts[band, 0], verts[band, 2]))) if np.any(band) else 0.24
        r = max(max_r + 0.092, 0.295)
        min_radial_clearance = min(min_radial_clearance, r - max_r)
        ribbon_pts.append([round(math.sin(angle) * r, 4), round(y, 4), round(math.cos(angle) * r, 4)])

    tree = cKDTree(verts)
    d3, _ = tree.query(np.array(ribbon_pts, dtype=np.float64), k=1, workers=-1)
    min_3d_clearance = float(np.min(d3))
    print(f'Ribbon clearance: min radial={min_radial_clearance:.4f}m, min 3D={min_3d_clearance:.4f}m')
    assert min_radial_clearance >= 0.085 and min_3d_clearance >= 0.085, 'Ribbon clearance below 0.085m!'

    return anchors, ribbon_pts


def write_tbh2(path, verts, norms, uvs, colors_lin, idx):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    header = struct.pack('<III', TBH2_MAGIC, len(verts), idx.size)
    with open(path, 'wb') as f:
        f.write(header)
        f.write(verts.astype('<f4').tobytes())
        f.write(norms.astype('<f4').tobytes())
        f.write(uvs.astype('<f4').tobytes())
        f.write(colors_lin.astype('<f4').tobytes())
        f.write(idx.astype('<u4').tobytes())
    size_bytes = os.path.getsize(path)
    expected_bytes = 12 + len(verts) * (3 + 3 + 2 + 3) * 4 + idx.size * 4
    assert size_bytes == expected_bytes, f'TBH2 byte size mismatch: {size_bytes} != {expected_bytes}'
    print(f'Wrote {path}: {size_bytes / (1024 * 1024):.2f} MB ({size_bytes:,} bytes)')
    if size_bytes >= MAX_BIN_BYTES:
        raise RuntimeError(f'Binary size {size_bytes} exceeds 6 MB budget!')
    return size_bytes


def main():
    warnings.simplefilter('error', RuntimeWarning)
    t_start = time.time()

    tris = load_stl(STL_PATH)
    tris = orient_and_normalize(tris, up_axis=UP_AXIS, extra_yaw_deg=EXTRA_YAW_DEG)
    verts, idx = cluster_decimate(tris, target_tris=TARGET_TRIS)

    W, has_nbr = build_uniform_weight_matrix(len(verts), idx)
    verts = taubin_smooth(verts, W, has_nbr, passes=2, lam=0.36, mu=-0.38)
    verts, idx = drop_degenerate_tris(verts, idx)

    idx, norms = fix_winding_and_normals(verts, idx)

    # Rebuild adjacency cleanly in case any degenerate triangles were dropped post-smoothing
    W, has_nbr = build_uniform_weight_matrix(len(verts), idx)
    ao_vals, srgb, colors_lin = bake_ao_and_cavity(verts, norms, W, has_nbr)
    uvs = compute_cylindrical_uvs(verts)

    # Final finiteness guard before writing binary
    for name, arr in [('positions', verts), ('normals', norms), ('uvs', uvs), ('colors_lin', colors_lin)]:
        assert np.all(np.isfinite(arr)), f'Non-finite values in {name}'

    write_tbh2(BIN_OUT, verts, norms, uvs, colors_lin, idx)

    anchors, ribbon_pts = build_anchors_and_ribbon(verts, norms)
    os.makedirs(os.path.dirname(META_OUT), exist_ok=True)
    with open(META_OUT, 'w') as f:
        json.dump({'anchors': anchors, 'ribbonPoints': ribbon_pts}, f, indent=2)
    print('Anchors:')
    for k, a in anchors.items():
        print(f"  {k}: pos={a['position']} norm={a['normal']}")
    print(f'Wrote {META_OUT} ({len(ribbon_pts)} ribbon points)')

    render_4panel_hd(verts, norms, srgb, idx, PREVIEW_OUT)
    print(
        f'DONE in {time.time() - t_start:.2f}s | '
        f'verts={len(verts):,}, tris={len(idx):,}, '
        f'ao(min/med/max)=({ao_vals.min():.4f}/{np.median(ao_vals):.4f}/{ao_vals.max():.4f})'
    )


if __name__ == '__main__':
    main()
