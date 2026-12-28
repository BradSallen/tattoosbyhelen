"""
Step 2.3: Finalize the head-prioritized QEM Roman Empress mesh:
  - Drop degenerate triangles, fix winding, compute clean area-weighted smooth normals
  - Bake airbrush-smooth multi-scale hemisphere AO ONLY (zero high-freq curvature pitting)
  - 2 sparse graph smoothing passes on scalar AO only
  - Warm museum Carrara sRGB ramp (#7C6D62 -> #CFC6BC -> #F5EFE8)
  - Re-snap 6 placement anchors & helical orbital ribbon -> src/three/sculptureMeta.json
  - Write /tmp/statue_qem_final.bin
  - Render 4-panel HD diagnostic image /tmp/roman_statue_qem_check.png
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
IN_PATH = sys.argv[1] if len(sys.argv) > 1 else '/tmp/statue_qem_raw.bin'
OUT_FINAL = sys.argv[2] if len(sys.argv) > 2 else '/tmp/statue_qem_final.bin'
META_OUT = os.path.join(ROOT, 'src/three/sculptureMeta.json')
PREVIEW_OUT = '/tmp/roman_statue_qem_check.png'

REST_Y = 0.002

# Warm museum Carrara sRGB ramp (legible ivory highlights against snow & velvety antique shadow)
RAMP_STOPS_AO = np.array([0.20, 0.58, 1.00], dtype=np.float64)
RAMP_STOPS_SRGB = np.array([
    [0x7C, 0x6D, 0x62],  # velvety warm antique crevice
    [0xCF, 0xC6, 0xBC],  # sculpted gallery mid-tone
    [0xF5, 0xEF, 0xE8],  # creamy classical ivory highlight
], dtype=np.float64) / 255.0


def load_qem_raw(path):
    with open(path, 'rb') as f:
        header = f.read(8)
        v_count, i_count = struct.unpack('<II', header)
        verts = np.frombuffer(f.read(v_count * 3 * 4), dtype='<f4').reshape(v_count, 3).astype(np.float64)
        idx = np.frombuffer(f.read(i_count * 4), dtype='<u4').reshape(i_count // 3, 3).astype(np.int64)
    print(f'Loaded QEM raw mesh: {len(verts):,} verts, {len(idx):,} tris')
    return verts, idx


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
    keep = (
        np.isfinite(mag2)
        & (mag2 > area_eps * area_eps)
        & (idx[:, 0] != idx[:, 1])
        & (idx[:, 1] != idx[:, 2])
        & (idx[:, 0] != idx[:, 2])
    )
    dropped = int(np.sum(~keep))
    if dropped:
        print(f'Dropped {dropped:,} zero-area/degenerate triangles')
        idx = idx[keep]
        verts, idx = compact_mesh(verts, idx)
    return verts, idx


def normalize_vectors(vecs, fallback):
    lens = np.linalg.norm(vecs, axis=1)
    good = np.isfinite(lens) & (lens > 1e-12)
    out = np.empty_like(vecs, dtype=np.float64)
    out[good] = vecs[good] / lens[good, None]
    if not np.all(good):
        fb = fallback[~good]
        fb_len = np.linalg.norm(fb, axis=1)
        fb_good = np.isfinite(fb_len) & (fb_len > 1e-12)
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

    vn, fn = compute_smooth_normals(verts, idx)
    radial_dot = float(np.mean(np.sum(radial * vn, axis=1)))
    if radial_dot < 0.0:
        print(f'Global radial dot negative ({radial_dot:.5f}); flipping all triangles')
        idx = idx[:, [0, 2, 1]].copy()
        vn, fn = compute_smooth_normals(verts, idx)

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

    vn, _ = compute_smooth_normals(verts, idx)
    radial_dot_final = float(np.mean(np.sum(radial * vn, axis=1)))
    if radial_dot_final < 0.0:
        idx = idx[:, [0, 2, 1]].copy()
        vn = -vn
        radial_dot_final = -radial_dot_final

    assert np.all(np.isfinite(verts)), 'Non-finite vertices'
    assert np.all(np.isfinite(vn)), 'Non-finite normals'
    n_norms = np.linalg.norm(vn, axis=1)
    print(f'Normals OK: mean radial dot={radial_dot_final:.5f}, |n| in [{n_norms.min():.5f}, {n_norms.max():.5f}]')
    return idx, vn


def build_uniform_weight_matrix(n_verts, idx):
    i0, i1, i2 = idx[:, 0], idx[:, 1], idx[:, 2]
    rows = np.concatenate([i0, i1, i2, i1, i2, i0])
    cols = np.concatenate([i1, i2, i0, i0, i1, i2])
    data = np.ones(rows.shape[0], dtype=np.float64)
    adj = sparse.coo_matrix((data, (rows, cols)), shape=(n_verts, n_verts)).tocsr()
    adj.setdiag(0.0)
    adj.eliminate_zeros()
    adj.data[:] = 1.0

    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.zeros_like(deg)
    has_nbr = deg > 0
    inv_deg[has_nbr] = 1.0 / deg[has_nbr]
    W = sparse.diags(inv_deg) @ adj
    return W, has_nbr


def grid_subsample(verts, cell_size):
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
    tree = cKDTree(sample_pts)
    n_v = len(verts)
    k_query = min(k + 1, len(sample_pts))
    occ_out = np.zeros(n_v, dtype=np.float64)
    sigma2 = 2.0 * (radius * 0.85) ** 2

    for start in range(0, n_v, chunk_size):
        end = min(start + chunk_size, n_v)
        p = verts[start:end]
        n = norms[start:end]
        dists, nbr_idx = tree.query(p, k=k_query, workers=-1)
        if k_query == 1:
            dists = dists[:, None]
            nbr_idx = nbr_idx[:, None]

        nbrs = sample_pts[nbr_idx]
        diff = nbrs - p[:, None, :]
        valid = dists > 1e-6
        safe_d = np.where(valid, dists, 1.0)

        cos_theta = np.sum(diff * n[:, None, :], axis=2) / safe_d
        w = np.where(valid, np.exp(-(dists * dists) / sigma2), 0.0)
        w = np.where(dists <= radius * 2.4, w, 0.0)
        occ_raw = np.maximum(0.0, cos_theta - cos_bias)

        w_sum = np.sum(w, axis=1)
        mean_occ = np.where(w_sum > 1e-8, np.sum(occ_raw * w, axis=1) / np.maximum(w_sum, 1e-8), 0.0)
        occ_out[start:end] = np.clip(mean_occ, 0.0, 1.0)

    return occ_out


def bake_smooth_ao(verts, norms, W, has_nbr):
    t0 = time.time()
    fine_pts = grid_subsample(verts, cell_size=0.0045)
    mid_pts = grid_subsample(verts, cell_size=0.015)
    macro_pts = grid_subsample(verts, cell_size=0.032)
    print(
        f'AO query sets: fine={len(fine_pts):,} (r=0.012), '
        f'mid={len(mid_pts):,} (r=0.042), macro={len(macro_pts):,} (r=0.125)'
    )

    occ_fine = compute_hemisphere_ao_scale(verts, norms, fine_pts, radius=0.012, k=14, cos_bias=0.03)
    occ_mid = compute_hemisphere_ao_scale(verts, norms, mid_pts, radius=0.042, k=18, cos_bias=0.025)
    occ_macro = compute_hemisphere_ao_scale(verts, norms, macro_pts, radius=0.125, k=24, cos_bias=0.02)

    print(
        f'  Raw occ (p50/p95): fine=({np.median(occ_fine):.4f}/{np.percentile(occ_fine, 95):.4f}), '
        f'mid=({np.median(occ_mid):.4f}/{np.percentile(occ_mid, 95):.4f}), '
        f'macro=({np.median(occ_macro):.4f}/{np.percentile(occ_macro, 95):.4f})'
    )

    occ = 0.30 * occ_fine + 0.35 * occ_mid + 0.35 * occ_macro
    ao_hemi = np.clip(1.0 - np.clip(occ * 2.55, 0.0, 0.80), 0.20, 1.0)

    # Very gentle broad 2-hop concavity only (<= 0.06 weight) — zero high-frequency curv_fine speckling!
    avg1 = W @ verts
    avg2 = W @ avg1
    lap2 = np.where(has_nbr[:, None], avg2 - verts, 0.0)
    curv_broad = np.sum(norms * lap2, axis=1)
    cav_broad = np.tanh(curv_broad / 0.0055)
    ao = ao_hemi - np.maximum(0.0, cav_broad) * 0.055

    # 2 sparse graph smoothing passes on scalar AO only for airbrush-smooth marble gradients
    ao_s = np.clip(ao, 0.0, 1.0)
    for _ in range(2):
        ao_s = np.where(has_nbr, 0.55 * ao_s + 0.45 * (W @ ao_s), ao_s)
    ao_final = np.clip(ao_s, 0.0, 1.0)
    assert np.all(np.isfinite(ao_final)), 'Non-finite AO values'

    srgb = np.empty((len(verts), 3), dtype=np.float64)
    for c in range(3):
        srgb[:, c] = np.interp(ao_final, RAMP_STOPS_AO, RAMP_STOPS_SRGB[:, c])
    srgb = np.clip(srgb, 0.0, 1.0)
    srgb_u8 = np.clip(np.rint(srgb * 255.0), 0, 255).astype(np.uint8)

    print(
        f'AO bake completed in {time.time() - t0:.2f}s | '
        f'AO min={ao_final.min():.4f}, p05={np.percentile(ao_final, 5):.4f}, '
        f'median={np.median(ao_final):.4f}, p95={np.percentile(ao_final, 95):.4f}, max={ao_final.max():.4f}'
    )
    return srgb, srgb_u8


def find_surface_anchor(verts, norms, target_pt, desired_dir, min_align=0.35):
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
    score = dists + (1.0 - am) * 0.075
    best = int(np.argmin(score))
    pos = vm[best]
    norm = nm[best] / max(float(np.linalg.norm(nm[best])), 1e-12)
    return {
        'position': [round(float(pos[0]), 5), round(float(pos[1]), 5), round(float(pos[2]), 5)],
        'normal': [round(float(norm[0]), 5), round(float(norm[1]), 5), round(float(norm[2]), 5)],
    }


def build_anchors_and_ribbon(verts, norms):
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

    ribbon_pts = []
    steps = 48
    min_radial_clearance = 1e9
    for i in range(steps):
        t = i / (steps - 1)
        y = 1.56 - t * 1.32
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
    bg=(224, 218, 210),
    x_center=0.0,
    zoom_margin=0.04,
):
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

    # Chiaroscuro museum lighting matching GalleryScene.ts
    key = np.array([0.62, 0.42, 0.66], dtype=np.float64)
    key /= np.linalg.norm(key)
    fill = np.array([-0.68, 0.20, 0.70], dtype=np.float64)
    fill /= np.linalg.norm(fill)

    ndotl_key = np.maximum(0.0, nx * key[0] + ny * key[1] + nz * key[2])
    ndotl_fill = np.maximum(0.0, nx * fill[0] + ny * fill[1] + nz * fill[2])
    rim = np.power(np.maximum(0.0, 1.0 - np.abs(nz)), 2.2) * np.maximum(0.0, ny * 0.4 + 0.6)

    h_vec = key + np.array([0.0, 0.0, 1.0])
    h_vec /= np.linalg.norm(h_vec)
    spec = np.power(np.maximum(0.0, nx * h_vec[0] + ny * h_vec[1] + nz * h_vec[2]), 28.0) * 0.16

    light = 0.24 + 0.72 * ndotl_key + 0.16 * ndotl_fill + 0.10 * rim
    lit = np.clip(srgb * light[:, None] + spec[:, None] * 0.75 * np.array([1.0, 0.98, 0.95]), 0.0, 1.0)

    span_y = (y_max_view - y_min_view) * (1.0 + 2.0 * zoom_margin)
    scale = (height - 48) / span_y
    y_mid = 0.5 * (y_min_view + y_max_view)
    sx = (px - x_center) * scale + width * 0.5
    sy_px = height * 0.5 + 10.0 - (py - y_mid) * scale

    i0, i1, i2 = idx[:, 0], idx[:, 1], idx[:, 2]
    ax, ay, az = sx[i0], sy_px[i0], pz[i0]
    bx, by, bz = sx[i1], sy_px[i1], pz[i1]
    cx, cy_p, cz = sx[i2], sy_px[i2], pz[i2]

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

    ix0 = np.clip(np.floor(min_x[v_idx]).astype(np.int32), 0, width - 1)
    ix1 = np.clip(np.ceil(max_x[v_idx]).astype(np.int32), 0, width - 1)
    iy0 = np.clip(np.floor(min_y[v_idx]).astype(np.int32), 0, height - 1)
    iy1 = np.clip(np.ceil(max_y[v_idx]).astype(np.int32), 0, height - 1)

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
        cc = w0 * lit[ti0[inside]] + w1 * lit[ti1[inside]] + w2 * lit[ti2[inside]]
        order = np.argsort(zz)
        uu, vv, zz, cc = uu[order], vv[order], zz[order], cc[order]
        higher = zz >= zbuf[vv, uu]
        zbuf[vv[higher], uu[higher]] = zz[higher]
        img[vv[higher], uu[higher]] = np.clip(cc[higher] * 255.0 + 0.5, 0, 255).astype(np.uint8)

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
            col = (
                w0[m][front, None] * lit[i0[g]]
                + w1[m][front, None] * lit[i1[g]]
                + w2[m][front, None] * lit[i2[g]]
            )
            img[py_i, px_i] = np.clip(col * 255.0 + 0.5, 0, 255).astype(np.uint8)

    return img


def render_4panel_hd(verts, norms, srgb, idx, out_path):
    t0 = time.time()
    pw, ph = 560, 740
    canvas = Image.new('RGB', (pw * 4, ph), (60, 64, 70))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 18)
    except Exception:
        font = ImageFont.load_default()

    panels = [
        ('FRONT (+Z)', dict(yaw_deg=0.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0, bg=(218, 212, 204))),
        ('BACK (-Z)', dict(yaw_deg=180.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0, bg=(218, 212, 204))),
        ('3/4 RIGHT', dict(yaw_deg=32.0, pitch_deg=0.0, y_min_view=0.0, y_max_view=1.76, x_center=0.0, bg=(218, 212, 204))),
        ('FACE, CROWN & HAND', dict(yaw_deg=8.0, pitch_deg=-2.0, y_min_view=1.30, y_max_view=1.75, x_center=0.0, bg=(56, 60, 66))),
    ]

    for i, (label, kwargs) in enumerate(panels):
        arr = rasterize_panel(verts, norms, srgb, idx, pw, ph, **kwargs)
        canvas.paste(Image.fromarray(arr), (i * pw, 0))
        tx, ty = i * pw + 16, 14
        bbox = draw.textbbox((tx, ty), label, font=font)
        draw.rectangle([bbox[0] - 8, bbox[1] - 5, bbox[2] + 8, bbox[3] + 5], fill=(32, 28, 24))
        draw.text((tx, ty), label, fill=(248, 242, 234), font=font)
        if i > 0:
            draw.line([(i * pw, 0), (i * pw, ph)], fill=(180, 170, 158), width=2)

    canvas.save(out_path)
    print(f'Saved HD 4-panel QEM preview ({pw * 4}x{ph}) to {out_path} in {time.time() - t0:.2f}s')


def main():
    warnings.simplefilter('error', RuntimeWarning)
    t_start = time.time()

    verts, idx = load_qem_raw(IN_PATH)
    verts, idx = drop_degenerate_tris(verts, idx)

    # Ensure base rests cleanly at REST_Y and X/Z centered
    y_min = float(verts[:, 1].min())
    verts[:, 1] += REST_Y - y_min
    verts[:, 0] -= 0.5 * (float(verts[:, 0].min()) + float(verts[:, 0].max()))
    verts[:, 2] -= 0.5 * (float(verts[:, 2].min()) + float(verts[:, 2].max()))

    idx, norms = fix_winding_and_normals(verts, idx)
    W, has_nbr = build_uniform_weight_matrix(len(verts), idx)
    srgb, srgb_u8 = bake_smooth_ao(verts, norms, W, has_nbr)

    anchors, ribbon_pts = build_anchors_and_ribbon(verts, norms)
    meta = {
        'model': 'Pudicitia (KAS199, CC0 SMK Copenhagen)',
        'pipeline': 'QEM-head-prioritized + TBH3',
        'height': round(float(verts[:, 1].max() - verts[:, 1].min()), 4),
        'vertexCount': int(len(verts)),
        'triangleCount': int(len(idx)),
        'anchors': anchors,
        'ribbonPoints': ribbon_pts,
    }
    os.makedirs(os.path.dirname(META_OUT), exist_ok=True)
    with open(META_OUT, 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=2)
    print(f'Wrote {META_OUT}')

    bmin = verts.min(axis=0).astype('<f4')
    bmax = verts.max(axis=0).astype('<f4')
    header = struct.pack('<II', len(verts), idx.size)
    with open(OUT_FINAL, 'wb') as f:
        f.write(header)
        f.write(bmin.tobytes())
        f.write(bmax.tobytes())
        f.write(verts.astype('<f4').tobytes())
        f.write(norms.astype('<f4').tobytes())
        f.write(srgb_u8.tobytes())
        f.write(idx.astype('<u4').tobytes())

    mb = os.path.getsize(OUT_FINAL) / (1024 * 1024)
    print(f'Wrote {OUT_FINAL} ({mb:.2f} MB) | bbox min={bmin.round(4)}, max={bmax.round(4)}')

    render_4panel_hd(verts, norms, srgb, idx, PREVIEW_OUT)
    print(f'Total finalize time: {time.time() - t_start:.2f}s')


if __name__ == '__main__':
    main()
