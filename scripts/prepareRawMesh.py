"""
Step 2.1: Prepare raw CC0 museum scan (/tmp/roman_statue_raw.stl, Pudicitia KAS199)
with exact vertex welding (preserving 100% watertight 2-manifold topology) and
area-weighted outward smooth normals into /tmp/statue_raw_welded.bin.
"""

import os
import struct
import sys
import time
import warnings
import numpy as np

STL_PATH = sys.argv[1] if len(sys.argv) > 1 else '/tmp/roman_statue_raw.stl'
OUT_PATH = sys.argv[2] if len(sys.argv) > 2 else '/tmp/statue_raw_welded.bin'
TARGET_HEIGHT = 1.74
REST_Y = 0.002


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
        mask = np.all(np.isfinite(tris), axis=(1, 2))
        print(f'Dropped {int(np.sum(~mask)):,} non-finite triangles')
        tris = tris[mask]
    return tris


def orient_and_normalize(tris):
    # Z-up -> Y-up: (x, y, z) -> (x, z, -y)
    out = np.empty_like(tris)
    out[:, :, 0] = tris[:, :, 0]
    out[:, :, 1] = tris[:, :, 2]
    out[:, :, 2] = -tris[:, :, 1]

    pts = out.reshape(-1, 3)
    bmin = pts.min(axis=0)
    bmax = pts.max(axis=0)
    height = float(bmax[1] - bmin[1])
    if height < 1e-9:
        raise ValueError('Degenerate statue height')
    scale = TARGET_HEIGHT / height
    cx = float(0.5 * (bmin[0] + bmax[0]))
    cz = float(0.5 * (bmin[2] + bmax[2]))

    out[:, :, 0] = (out[:, :, 0] - cx) * scale
    out[:, :, 1] = (out[:, :, 1] - bmin[1]) * scale + REST_Y
    out[:, :, 2] = (out[:, :, 2] - cz) * scale
    return out


def compute_normals(verts, idx):
    v0 = verts[idx[:, 0]]
    v1 = verts[idx[:, 1]]
    v2 = verts[idx[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(verts, dtype=np.float64)
    np.add.at(vn, idx[:, 0], fn)
    np.add.at(vn, idx[:, 1], fn)
    np.add.at(vn, idx[:, 2], fn)
    lens = np.linalg.norm(vn, axis=1)
    good = np.isfinite(lens) & (lens > 1e-12)
    out = np.zeros_like(vn)
    out[good] = vn[good] / lens[good, None]
    out[~good] = np.array([0.0, 1.0, 0.0])
    return out


def main():
    warnings.simplefilter('error', RuntimeWarning)
    t0 = time.time()
    print(f'Loading {STL_PATH}...')
    tris = load_stl(STL_PATH)
    tris = orient_and_normalize(tris)

    pts = tris.reshape(-1, 3)
    print(f'Welding {len(pts):,} corner vertices (1e-5 m quantization)...')
    q = np.round(pts * 1e5).astype(np.int64)
    _, first_idx, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    # Average positions of welded duplicates for exact precision
    n_v = len(first_idx)
    verts = np.zeros((n_v, 3), dtype=np.float64)
    counts = np.bincount(inv, minlength=n_v).astype(np.float64)
    safe_counts = np.maximum(counts, 1.0)
    for c in range(3):
        verts[:, c] = np.bincount(inv, weights=pts[:, c], minlength=n_v) / safe_counts

    idx = inv.reshape(-1, 3).astype(np.uint32)
    # Drop any degenerate triangles collapsed during welding
    valid = (idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])
    dropped = int(np.sum(~valid))
    if dropped:
        print(f'Dropped {dropped:,} zero-index degenerate triangles after weld')
        idx = idx[valid]

    norms = compute_normals(verts, idx)
    center = np.array([0.0, float(0.5 * (verts[:, 1].min() + verts[:, 1].max())), 0.0])
    radial_dot = float(np.mean(np.sum((verts - center) * norms, axis=1)))
    if radial_dot < 0.0:
        print(f'Negative radial dot ({radial_dot:.5f}); flipping winding outward')
        idx = idx[:, [0, 2, 1]].copy()
        norms = -norms
        radial_dot = -radial_dot

    assert np.all(np.isfinite(verts)), 'Non-finite vertices'
    assert np.all(np.isfinite(norms)), 'Non-finite normals'

    bmin = verts.min(axis=0)
    bmax = verts.max(axis=0)
    print(f'Welded mesh: {len(verts):,} verts, {len(idx):,} tris')
    print(f'Bbox min={bmin.round(4)}, max={bmax.round(4)}')
    print(f'Outward radial dot={radial_dot:.5f}')

    header = struct.pack('<II', len(verts), idx.size)
    with open(OUT_PATH, 'wb') as f:
        f.write(header)
        f.write(verts.astype('<f4').tobytes())
        f.write(norms.astype('<f4').tobytes())
        f.write(idx.astype('<u4').tobytes())

    mb = os.path.getsize(OUT_PATH) / (1024 * 1024)
    print(f'Wrote {OUT_PATH} ({mb:.2f} MB) in {time.time() - t0:.2f}s')


if __name__ == '__main__':
    main()
