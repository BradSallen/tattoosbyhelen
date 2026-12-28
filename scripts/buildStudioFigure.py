"""
Builds the photorealistic, naturally smiling, artist-clothed CC0 MakeHuman studio figure for Tattoos by Helen:
  - CC0 hm08 female base anatomy + subtle warm Duchenne smile FACS morphs (faceunits01)
  - Exact anatomical arm biomechanics (hinge-axis elbow un-bend + forearm pronation so palms rest toward thighs)
  - 1-level UV-seam-safe Catmull-Clark subdivision on BodySkin (107k tris)
  - ZERO jagged SDF clothing! 100% artist-modeled PURE-QUAD CC0 sportswear + 1x Catmull-Clark:
      * SportsBra: punkduck_sport_bra (racerback sports bra, smooth rolled edges, open upper back!)
      * Shorts: female_sportsuit01 pants cleanly trimmed along a symmetric pure-quad upper-thigh loop (biker shorts!)
  - Real CC0 textures (clean skin — NO tattoos stamped on skin; crisp placement beacons point to each spot!):
      * BodySkin: young_lightskinned_female_diffuse.png (2048px) + subtle micro-pore normal map (1024px)
      * RealisticEyes: eyes/high-poly.obj (.mhclo) + brown_eye.png (512px RGBA keeping cornea alpha=0)
      * Eyebrows: mindfront_eyebrows_01 (soft natural 3D strand brows, gentle arched expression!)
      * Eyelashes: eyelashes02 (wispy feathered alpha lashes)
      * StrandHair: rehmanpolanski_hair_bun_brown (sleek brunette bun w/ rosewood hair tie, 100% open spine!)
"""

import json
import math
import os
import struct
import time
import warnings
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage, sparse
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MH_DIR = '/tmp/mh_assets'
REAL_DIR = '/tmp/mh_real'
FACE_DIR = os.path.join(REAL_DIR, 'face_targets')
MODELS_DIR = os.path.join(ROOT, 'public/models')
GLB_OUT = os.path.join(MODELS_DIR, 'studio-figure.glb')
META_OUT = os.path.join(ROOT, 'src/three/sculptureMeta.json')
PREVIEW_OUT = '/tmp/studio_figure_check.png'

TARGET_HEIGHT = 1.74
REST_Y = 0.002


# ============================================================
# 1. MATH HELPERS
# ============================================================

def smoothstep(edge0, edge1, x):
    if edge1 < edge0:
        t = np.clip((edge0 - x) / max(edge0 - edge1, 1e-12), 0.0, 1.0)
    else:
        t = np.clip((x - edge0) / max(edge1 - edge0, 1e-12), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rot_axis_angle(axis, deg):
    a = np.asarray(axis, dtype=np.float64)
    n = np.linalg.norm(a)
    if n < 1e-12 or abs(deg) < 1e-9:
        return np.eye(3, dtype=np.float64)
    a = a / n
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    x, y, z = a
    return np.array([
        [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
        [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
        [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)],
    ], dtype=np.float64)


def euler_xyz(rx, ry, rz):
    return rot_axis_angle([0, 0, 1], rz) @ rot_axis_angle([0, 1, 0], ry) @ rot_axis_angle([1, 0, 0], rx)


def normalize_vecs(v, fallback=None):
    lens = np.linalg.norm(v, axis=-1, keepdims=True)
    good = lens > 1e-10
    out = np.where(good, v / np.maximum(lens, 1e-10), 0.0)
    if fallback is not None:
        out = np.where(good, out, fallback)
    else:
        fb = np.zeros_like(v)
        fb[..., 1] = 1.0
        out = np.where(good, out, fb)
    return out


# ============================================================
# 2. BASE.OBJ, BODY MORPHS & WARM FACS SMILE EXPRESSION
# ============================================================

def parse_base_obj(path):
    verts, uvs, groups = [], [], {}
    cur_g = 'default'
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('v '):
                p = line.split()
                verts.append([float(p[1]), float(p[2]), float(p[3])])
            elif line.startswith('vt '):
                p = line.split()
                uvs.append([float(p[1]), float(p[2])])
            elif line.startswith('g '):
                cur_g = line.split()[1]
                groups.setdefault(cur_g, [])
            elif line.startswith('f '):
                face = []
                for tok in line.split()[1:]:
                    parts = tok.split('/')
                    vi = int(parts[0]) - 1
                    ti = int(parts[1]) - 1 if len(parts) > 1 and parts[1] else -1
                    face.append((vi, ti))
                groups.setdefault(cur_g, []).append(face)
    return np.array(verts, dtype=np.float64), np.array(uvs, dtype=np.float64), groups


def apply_target_file(mv, full_path, weight, label):
    if not os.path.exists(full_path):
        print(f'  [skip missing] {label}')
        return
    count = 0
    with open(full_path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            p = line.split()
            vi = int(p[0])
            if vi < len(mv):
                mv[vi] += weight * np.array([float(p[1]), float(p[2]), float(p[3])])
                count += 1
    print(f'  Target {label:58s} {count:6,d} deltas (w={weight:.2f})')


def apply_targets(verts):
    mv = verts.copy()
    body_targets = [
        ('caucasian-female-young.target', 1.0),
        ('female-young-averagemuscle-averageweight-idealproportions.target', 0.65),
        ('bodyshapes-elvs-fem-neat-hourglass.target', 0.25),
        ('head-oval.target', 0.10),
        ('mouth-angles-up.target', 0.14),
    ]
    for fname, w in body_targets:
        apply_target_file(mv, os.path.join(MH_DIR, fname), w, fname)

    # Natural feminine facial proportions (Rule-of-Thirds forehead, balanced cheekbones, soft nose/lips/chin)
    prop_targets = [
        ('forehead-scale-vert-decr.target', 0.38),
        ('l-cheek-bones-incr.target', 0.22),
        ('r-cheek-bones-incr.target', 0.22),
        ('nose-width2-decr.target', 0.18),
        ('nose-point-up.target', 0.12),
        ('mouth-lowerlip-volume-incr.target', 0.16),
        ('mouth-upperlip-volume-incr.target', 0.12),
        ('mouth-cupidsbow-incr.target', 0.16),
        ('chin-width-decr.target', 0.16),
        ('chin-height-decr.target', 0.12),
        ('l-eye-corner2-up.target', 0.14),
        ('r-eye-corner2-up.target', 0.14),
        ('l-eye-scale-incr.target', 0.08),
        ('r-eye-scale-incr.target', 0.08),
    ]
    for fname, w in prop_targets:
        apply_target_file(mv, os.path.join(FACE_DIR, fname), w, f'face/{fname}')

    # Peaceful, serene classical porcelain composure (smoothly closed sculpted eyelids, delicate calm smile)
    facs_dir = os.path.join(REAL_DIR, 'faceunits_all/targets/faceunits')
    facs_targets = [
        ('eyeBlinkLeft.target', 0.94),
        ('eyeBlinkRight.target', 0.94),
        ('eyeSquintLeft.target', 0.08),
        ('eyeSquintRight.target', 0.08),
        ('mouthSmileLeft.target', 0.18),
        ('mouthSmileRight.target', 0.17),
        ('cheekSquintLeft.target', 0.08),
        ('cheekSquintRight.target', 0.08),
        ('mouthDimpleLeft.target', 0.06),
        ('mouthDimpleRight.target', 0.06),
        ('browInnerUp.target', 0.03),
        ('browOuterUpLeft.target', 0.06),
        ('browOuterUpRight.target', 0.06),
    ]
    for fname, w in facs_targets:
        apply_target_file(mv, os.path.join(facs_dir, fname), w, f'facs/{fname}')
    return mv


# ============================================================
# 3. EXACT ANATOMICAL ARM BIOMECHANICS & LBS SKINNING
# ============================================================

def pose_skeleton_lbs(rest_verts, groups):
    with open(os.path.join(MH_DIR, 'default.mhskel'), 'r', encoding='utf-8') as f:
        skel = json.load(f)
    with open(os.path.join(MH_DIR, 'default_weights.mhw'), 'r', encoding='utf-8') as f:
        mhw = json.load(f)

    bones = skel['bones']
    joints = skel['joints']
    weights_dict = mhw['weights']
    pivots = {b: rest_verts[spec_ids].mean(axis=0) for b, spec in bones.items() for spec_ids in [joints[spec['head']]]}
    tails = {b: rest_verts[spec_ids].mean(axis=0) for b, spec in bones.items() for spec_ids in [joints[spec['tail']]]}

    def bdir(bn):
        d = tails[bn] - pivots[bn]
        return d / max(float(np.linalg.norm(d)), 1e-10)

    # Pre-build rotation matrices dictionary so elbows & forearms rotate strictly around TRUE anatomical axes!
    bone_R = {
        'root': euler_xyz(0.0, -3.5, 1.4),
        'spine04': euler_xyz(0.0, 0.8, -0.7),
        'spine03': euler_xyz(0.0, 1.0, -0.8),
        'spine02': euler_xyz(0.4, 1.0, -0.5),
        'spine01': euler_xyz(0.4, 0.6, -0.3),
        'neck01': euler_xyz(0.6, 1.0, 0.2),
        'neck02': euler_xyz(0.6, 0.8, 0.2),
        'head': euler_xyz(1.2, 3.0, 1.4),

        # Soft relaxed shoulders (distributed across clavicle + upperarm01 + upperarm02 -> zero armpit pinch!)
        'clavicle.L': euler_xyz(0.0, 0.0, -4.0),
        'clavicle.R': euler_xyz(0.0, 0.0, 4.0),
        'upperarm01.L': euler_xyz(1.5, -2.5, -29.0),
        'upperarm01.R': euler_xyz(1.5, 2.5, 29.0),
        'upperarm02.L': euler_xyz(0.0, 0.0, -4.5),
        'upperarm02.R': euler_xyz(0.0, 0.0, 4.5),

        # Relaxed hip-width stance with subtle natural contrapposto
        'upperleg01.L': euler_xyz(0.5, 2.0, -3.5),
        'upperleg01.R': euler_xyz(-3.0, -4.5, 2.2),
        'lowerleg01.L': euler_xyz(0.5, 0.0, 0.0),
        'lowerleg01.R': euler_xyz(4.5, 0.0, 0.0),
        'foot.L': euler_xyz(-1.0, 2.5, 1.6),
        'foot.R': euler_xyz(-1.5, -5.0, -3.2),
    }

    # Exact hinge-axis elbow extension + forearm pronation (palms face naturally INWARD toward outer thighs!)
    for side, sgn in [('L', 1.0), ('R', -1.0)]:
        ua = bdir(f'upperarm02.{side}')
        la = bdir(f'lowerarm01.{side}')
        hinge = np.cross(ua, la)
        hinge = hinge / max(float(np.linalg.norm(hinge)), 1e-10)
        rest_angle = math.degrees(math.acos(np.clip(float(np.dot(ua, la)), -1.0, 1.0)))
        # Negative angle around cross(ua, la) rotates `la` BACK toward `ua` (straightening the arm naturally!)
        unbend_deg = -(rest_angle - 13.0)
        print(f'  Elbow.{side}: rest_flex={rest_angle:.1f}° -> unbend={unbend_deg:.1f}° (leaving ~13° soft bend)')
        bone_R[f'lowerarm01.{side}'] = rot_axis_angle(hinge, unbend_deg)

        # Gentle anatomical forearm pronation around the forearm's longitudinal axis
        fa = bdir(f'lowerarm02.{side}')
        bone_R[f'lowerarm02.{side}'] = rot_axis_angle(fa, -sgn * 22.0)
        bone_R[f'wrist.{side}'] = euler_xyz(1.5, 0.0, -sgn * 2.0)

        # Natural relaxed curled fingers
        for fidx, curl in [(2, 10.0), (3, 13.0), (4, 16.0), (5, 19.0)]:
            bone_R[f'finger{fidx}-1.{side}'] = euler_xyz(0.0, 0.0, -sgn * curl * 0.42)
            bone_R[f'finger{fidx}-2.{side}'] = euler_xyz(0.0, 0.0, -sgn * curl * 0.60)
            bone_R[f'finger{fidx}-3.{side}'] = euler_xyz(0.0, 0.0, -sgn * curl * 0.42)
        bone_R[f'finger1-1.{side}'] = euler_xyz(3.5, sgn * 7.0, 0.0)
        bone_R[f'finger1-2.{side}'] = euler_xyz(5.0, 0.0, 0.0)

    mats = {}

    def get_bone_mat(bname):
        if bname in mats:
            return mats[bname]
        spec = bones[bname]
        parent = spec.get('parent')
        p_mat = get_bone_mat(parent) if (parent and parent in bones) else np.eye(4, dtype=np.float64)
        p = pivots[bname]
        R = bone_R.get(bname, np.eye(3, dtype=np.float64))
        local = np.eye(4, dtype=np.float64)
        local[:3, :3] = R
        local[:3, 3] = p - R @ p
        m = p_mat @ local
        mats[bname] = m
        return m

    for bname in bones:
        get_bone_mat(bname)

    n_v = len(rest_verts)
    homo = np.ones((n_v, 4), dtype=np.float64)
    homo[:, :3] = rest_verts
    skin_mats = np.zeros((n_v, 4, 4), dtype=np.float64)
    wsum = np.zeros(n_v, dtype=np.float64)

    for bname, entries in weights_dict.items():
        if bname not in mats:
            continue
        M = mats[bname]
        vids = np.array([e[0] for e in entries], dtype=np.int64)
        ws = np.array([e[1] for e in entries], dtype=np.float64)
        valid = vids < n_v
        vids, ws = vids[valid], ws[valid]
        np.add.at(skin_mats, vids, ws[:, None, None] * M[None, :, :])
        np.add.at(wsum, vids, ws)

    has_w = wsum > 1e-6
    skin_mats[has_w] /= wsum[has_w, None, None]
    skin_mats[~has_w] = np.eye(4, dtype=np.float64)

    head_mat = mats['head']
    for gname in ['helper-l-eye', 'helper-r-eye', 'helper-l-eyelashes-1', 'helper-r-eyelashes-1']:
        gfaces = groups.get(gname, [])
        if gfaces:
            vids = sorted(set(vi for f in gfaces for vi, _ in f))
            skin_mats[vids] = head_mat

    posed = np.einsum('nij,nj->ni', skin_mats, homo)[:, :3]
    body_vids = sorted(set(vi for f in groups['body'] for vi, _ in f))
    bv = posed[body_vids]
    bmin, bmax = bv.min(axis=0), bv.max(axis=0)
    scale = TARGET_HEIGHT / float(bmax[1] - bmin[1])
    cx = 0.5 * float(bmin[0] + bmax[0])
    cz = 0.5 * float(bmin[2] + bmax[2])

    posed_n = np.empty_like(posed)
    posed_n[:, 0] = (posed[:, 0] - cx) * scale
    posed_n[:, 1] = (posed[:, 1] - bmin[1]) * scale + REST_Y
    posed_n[:, 2] = (posed[:, 2] - cz) * scale

    rbv = rest_verts[body_vids]
    rcx = 0.5 * float(rbv[:, 0].min() + rbv[:, 0].max())
    rcz = 0.5 * float(rbv[:, 2].min() + rbv[:, 2].max())
    r_ymin = float(rbv[:, 1].min())
    r_scale = TARGET_HEIGHT / float(rbv[:, 1].max() - r_ymin)
    rest_n = np.empty_like(rest_verts)
    rest_n[:, 0] = (rest_verts[:, 0] - rcx) * r_scale
    rest_n[:, 1] = (rest_verts[:, 1] - r_ymin) * r_scale + REST_Y
    rest_n[:, 2] = (rest_verts[:, 2] - rcz) * r_scale

    return posed_n, rest_n, head_mat, skin_mats, (cx, float(bmin[1]), cz, scale)


# ============================================================
# 4. PURE-QUAD .MHCLO LOADER, CATMULL-CLARK & NORMALS
# ============================================================

def parse_generic_obj(path):
    verts, uvs, faces = [], [], []
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            if line.startswith('v '):
                p = line.split()
                verts.append([float(p[1]), float(p[2]), float(p[3])])
            elif line.startswith('vt '):
                p = line.split()
                uvs.append([float(p[1]), float(p[2])])
            elif line.startswith('f '):
                face = []
                for tok in line.split()[1:]:
                    parts = tok.split('/')
                    vi = int(parts[0]) - 1
                    ti = int(parts[1]) - 1 if len(parts) > 1 and parts[1] else -1
                    face.append((vi, ti))
                if len(face) >= 3:
                    faces.append(face)
    return np.array(verts, dtype=np.float64), np.array(uvs, dtype=np.float64), faces


def fit_mhclo_raw(mhclo_path, obj_path, morphed, skin_mats, norm_info, head_mat=None, force_head_rigid=False):
    x_sc = y_sc = z_sc = None
    bindings = []
    in_verts = False
    with open(mhclo_path, 'r', encoding='utf-8') as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split()
            key = parts[0]
            if not in_verts:
                if key == 'x_scale':
                    x_sc = (int(parts[1]), int(parts[2]), float(parts[3]))
                elif key == 'y_scale':
                    y_sc = (int(parts[1]), int(parts[2]), float(parts[3]))
                elif key == 'z_scale':
                    z_sc = (int(parts[1]), int(parts[2]), float(parts[3]))
                elif key == 'verts':
                    in_verts = True
                continue
            if key == 'delete_verts':
                break
            try:
                if len(parts) == 1:
                    v0 = int(parts[0])
                    bindings.append((v0, v0, v0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0))
                elif len(parts) >= 9:
                    v0, v1, v2 = int(parts[0]), int(parts[1]), int(parts[2])
                    w0, w1, w2 = float(parts[3]), float(parts[4]), float(parts[5])
                    ox, oy, oz = float(parts[6]), float(parts[7]), float(parts[8])
                    bindings.append((v0, v1, v2, w0, w1, w2, ox, oy, oz))
            except ValueError:
                continue

    sx = abs(float(morphed[x_sc[0], 0] - morphed[x_sc[1], 0])) / max(x_sc[2], 1e-6) if x_sc else 1.0
    sy = abs(float(morphed[y_sc[0], 1] - morphed[y_sc[1], 1])) / max(y_sc[2], 1e-6) if y_sc else 1.0
    sz = abs(float(morphed[z_sc[0], 2] - morphed[z_sc[1], 2])) / max(z_sc[2], 1e-6) if z_sc else 1.0

    _, obj_uvs, obj_faces = parse_generic_obj(obj_path)
    n_bv = len(bindings)
    b_arr = np.array(bindings, dtype=np.float64)
    v0, v1, v2 = b_arr[:, 0].astype(np.int64), b_arr[:, 1].astype(np.int64), b_arr[:, 2].astype(np.int64)
    w0, w1, w2 = b_arr[:, 3:4], b_arr[:, 4:5], b_arr[:, 5:6]
    off = b_arr[:, 6:9] * np.array([[sx, sy, sz]])

    fit_p = w0 * morphed[v0] + w1 * morphed[v1] + w2 * morphed[v2] + off
    homo_fit = np.ones((n_bv, 4), dtype=np.float64)
    homo_fit[:, :3] = fit_p

    if force_head_rigid and head_mat is not None:
        posed = (homo_fit @ head_mat.T)[:, :3]
    else:
        M_blend = w0[:, :, None] * skin_mats[v0] + w1[:, :, None] * skin_mats[v1] + w2[:, :, None] * skin_mats[v2]
        posed = np.einsum('nij,nj->ni', M_blend, homo_fit)[:, :3]

    cx, ymin, cz, scale = norm_info
    posed_n = np.empty_like(posed)
    posed_n[:, 0] = (posed[:, 0] - cx) * scale
    posed_n[:, 1] = (posed[:, 1] - ymin) * scale + REST_Y
    posed_n[:, 2] = (posed[:, 2] - cz) * scale

    return posed_n, fit_p, obj_uvs, obj_faces


def faces_to_uv_split_tris(pos, uvs, faces):
    pair_map, out_p, out_uv, out_tris = {}, [], [], []
    n_v = len(pos)
    for f in faces:
        cids = []
        for vi, ti in f:
            if vi >= n_v:
                continue
            key = (vi, ti)
            if key not in pair_map:
                pair_map[key] = len(out_p)
                out_p.append(pos[vi])
                out_uv.append(uvs[ti] if (ti >= 0 and ti < len(uvs)) else [0.0, 0.0])
            cids.append(pair_map[key])
        for k in range(1, len(cids) - 1):
            out_tris.append([cids[0], cids[k], cids[k + 1]])
    out_p = np.array(out_p, dtype=np.float64)
    out_uv = np.array(out_uv, dtype=np.float64)
    out_tris = np.array(out_tris, dtype=np.int64)
    out_tris, out_n = compute_smooth_normals(out_p, out_tris)
    return out_p, out_n, out_uv, out_tris


def extract_submesh_quads(verts, rest_verts, uvs, raw_faces):
    vi_map, ti_map = {}, {}
    pos_list, rest_list, uv_list, fq_pos, fq_uv = [], [], [], [], []
    for f in raw_faces:
        if len(f) != 4:
            continue
        qp, qt = [], []
        for vi, ti in f:
            if vi not in vi_map:
                vi_map[vi] = len(pos_list)
                pos_list.append(verts[vi])
                rest_list.append(rest_verts[vi])
            qp.append(vi_map[vi])
            if ti >= 0 and ti < len(uvs):
                if ti not in ti_map:
                    ti_map[ti] = len(uv_list)
                    uv_list.append(uvs[ti])
                qt.append(ti_map[ti])
            else:
                qt.append(vi_map[vi])
        fq_pos.append(qp); fq_uv.append(qt)
    uv_arr = np.array(uv_list, dtype=np.float64) if uv_list else np.zeros((len(pos_list), 2), dtype=np.float64)
    return np.array(pos_list), np.array(rest_list), uv_arr, np.array(fq_pos, dtype=np.int64), np.array(fq_uv, dtype=np.int64)


def catmull_clark_subdivide(pos, rest, uvs, fq_pos, fq_uv, use_uv=True):
    n_v, n_f = len(pos), len(fq_pos)
    fp_pos = pos[fq_pos].mean(axis=1)
    fp_rest = rest[fq_pos].mean(axis=1)

    edge_faces, face_edge_keys = {}, []
    for fi in range(n_f):
        q = fq_pos[fi]
        keys = []
        for k in range(4):
            a, b = int(q[k]), int(q[(k + 1) % 4])
            ek = (a, b) if a < b else (b, a)
            keys.append(ek)
            edge_faces.setdefault(ek, []).append(fi)
        face_edge_keys.append(keys)

    edge_idx, ep_pos_list, ep_rest_list = {}, [], []
    v_boundary = np.zeros(n_v, dtype=bool)
    vb_pos, vb_rest, vb_cnt = np.zeros_like(pos), np.zeros_like(rest), np.zeros(n_v, dtype=np.int64)
    ve_pos, ve_rest, ve_cnt = np.zeros_like(pos), np.zeros_like(rest), np.zeros(n_v, dtype=np.int64)

    for ek, fis in edge_faces.items():
        a, b = ek
        edge_idx[ek] = len(ep_pos_list)
        mp, mr = 0.5 * (pos[a] + pos[b]), 0.5 * (rest[a] + rest[b])
        ve_pos[a] += mp; ve_pos[b] += mp
        ve_rest[a] += mr; ve_rest[b] += mr
        ve_cnt[a] += 1; ve_cnt[b] += 1
        if len(fis) == 2:
            f0, f1 = fis
            ep_pos_list.append(0.25 * (pos[a] + pos[b] + fp_pos[f0] + fp_pos[f1]))
            ep_rest_list.append(0.25 * (rest[a] + rest[b] + fp_rest[f0] + fp_rest[f1]))
        else:
            v_boundary[a] = True; v_boundary[b] = True
            vb_pos[a] += pos[b]; vb_pos[b] += pos[a]
            vb_rest[a] += rest[b]; vb_rest[b] += rest[a]
            vb_cnt[a] += 1; vb_cnt[b] += 1
            ep_pos_list.append(mp); ep_rest_list.append(mr)

    vf_pos, vf_rest, vf_cnt = np.zeros_like(pos), np.zeros_like(rest), np.zeros(n_v, dtype=np.int64)
    for fi in range(n_f):
        for vi in fq_pos[fi]:
            vf_pos[vi] += fp_pos[fi]; vf_rest[vi] += fp_rest[fi]; vf_cnt[vi] += 1

    new_p, new_r = pos.copy(), rest.copy()
    for vi in range(n_v):
        if vf_cnt[vi] == 0:
            continue
        if v_boundary[vi]:
            new_p[vi] = 0.75 * pos[vi] + 0.25 * (vb_pos[vi] / max(1, vb_cnt[vi]))
            new_r[vi] = 0.75 * rest[vi] + 0.25 * (vb_rest[vi] / max(1, vb_cnt[vi]))
        else:
            n = float(ve_cnt[vi])
            new_p[vi] = (vf_pos[vi] / float(vf_cnt[vi]) + 2.0 * (ve_pos[vi] / n) + (n - 3.0) * pos[vi]) / n
            new_r[vi] = (vf_rest[vi] / float(vf_cnt[vi]) + 2.0 * (ve_rest[vi] / n) + (n - 3.0) * rest[vi]) / n

    ep_pos, ep_rest = np.array(ep_pos_list), np.array(ep_rest_list)
    n_e = len(ep_pos)
    all_pos = np.vstack([new_p, ep_pos, fp_pos])
    all_rest = np.vstack([new_r, ep_rest, fp_rest])

    if use_uv:
        n_t = len(uvs)
        fp_uv = uvs[fq_uv].mean(axis=1)
        uv_edge_idx, uv_ep_list = {}, []
        for fi in range(n_f):
            qt = fq_uv[fi]
            for k in range(4):
                ta, tb = int(qt[k]), int(qt[(k + 1) % 4])
                uk = (ta, tb) if ta < tb else (tb, ta)
                if uk not in uv_edge_idx:
                    uv_edge_idx[uk] = len(uv_ep_list)
                    uv_ep_list.append(0.5 * (uvs[ta] + uvs[tb]))
        all_uv = np.vstack([uvs, np.array(uv_ep_list), fp_uv])
        n_ue = len(uv_ep_list)
    else:
        all_uv = np.zeros((len(all_pos), 2))

    new_fq_pos = np.empty((n_f * 4, 4), dtype=np.int64)
    new_fq_uv = np.empty((n_f * 4, 4), dtype=np.int64)
    for fi in range(n_f):
        qp, qt = fq_pos[fi], fq_uv[fi]
        f_p = n_v + n_e + fi
        e_p = [n_v + edge_idx[ek] for ek in face_edge_keys[fi]]
        if use_uv:
            f_t = n_t + n_ue + fi
            e_t = [n_t + uv_edge_idx[(int(qt[k]), int(qt[(k + 1) % 4])) if int(qt[k]) < int(qt[(k + 1) % 4]) else (int(qt[(k + 1) % 4]), int(qt[k]))] for k in range(4)]
        for k in range(4):
            oi = fi * 4 + k
            kp = (k - 1) % 4
            new_fq_pos[oi] = [qp[k], e_p[k], f_p, e_p[kp]]
            new_fq_uv[oi] = [qt[k], e_t[k], f_t, e_t[kp]] if use_uv else new_fq_pos[oi]

    return all_pos, all_rest, all_uv, new_fq_pos, new_fq_uv


def quads_to_uv_split_mesh(pos, rest, uvs, fq_pos, fq_uv):
    pair_map, out_p, out_r, out_uv, out_tris = {}, [], [], [], []
    for fi in range(len(fq_pos)):
        cids = []
        for k in range(4):
            vi, ti = int(fq_pos[fi, k]), int(fq_uv[fi, k])
            key = (vi, ti)
            if key not in pair_map:
                pair_map[key] = len(out_p)
                out_p.append(pos[vi]); out_r.append(rest[vi]); out_uv.append(uvs[ti])
            cids.append(pair_map[key])
        a, b, c, d = cids
        out_tris.append([a, b, c]); out_tris.append([a, c, d])
    return np.array(out_p), np.array(out_r), np.array(out_uv), np.array(out_tris, dtype=np.int64)


def compute_smooth_normals(verts, tris, ensure_outward_center=None):
    v0, v1, v2 = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(verts, dtype=np.float64)
    np.add.at(vn, tris[:, 0], fn)
    np.add.at(vn, tris[:, 1], fn)
    np.add.at(vn, tris[:, 2], fn)
    vn = normalize_vecs(vn)
    if ensure_outward_center is not None:
        if float(np.mean(np.sum((verts - ensure_outward_center) * vn, axis=1))) < 0:
            tris = tris[:, [0, 2, 1]].copy()
            vn = -vn
    return tris, vn


def build_adj_weight(n_v, tris):
    i0, i1, i2 = tris[:, 0], tris[:, 1], tris[:, 2]
    rows = np.concatenate([i0, i1, i2, i1, i2, i0])
    cols = np.concatenate([i1, i2, i0, i0, i1, i2])
    adj = sparse.coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(n_v, n_v)).tocsr()
    adj.setdiag(0.0); adj.eliminate_zeros(); adj.data[:] = 1.0
    deg = np.asarray(adj.sum(axis=1)).ravel()
    return sparse.diags(np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0)) @ adj, deg > 0


def bake_soft_ao(verts, norms, tris, dark_srgb, mid_srgb, hi_srgb, strength=1.0):
    W, has_nbr = build_adj_weight(len(verts), tris)

    def occ_scale(radius, k, cell):
        bmin = verts.min(0); spans = verts.max(0) - bmin
        q = np.floor((verts - bmin) / cell).astype(np.int64)
        ny = int(math.floor(spans[1] / cell)) + 2
        nz = int(math.floor(spans[2] / cell)) + 2
        keys = q[:, 0] * (ny * nz) + q[:, 1] * nz + q[:, 2]
        uniq, inv = np.unique(keys, return_inverse=True)
        pts = np.zeros((len(uniq), 3))
        cnt = np.maximum(np.bincount(inv).astype(np.float64), 1.0)
        for c in range(3):
            pts[:, c] = np.bincount(inv, weights=verts[:, c]) / cnt
        tree = cKDTree(pts)
        kq = min(k + 1, len(pts))
        occ = np.zeros(len(verts))
        sig2 = 2.0 * (radius * 0.85) ** 2
        for s in range(0, len(verts), 14000):
            e = min(s + 14000, len(verts))
            d, ni = tree.query(verts[s:e], k=kq, workers=-1)
            diff = pts[ni] - verts[s:e, None, :]
            val = d > 1e-6
            sd = np.where(val, d, 1.0)
            ct = np.sum(diff * norms[s:e, None, :], axis=2) / sd
            w = np.where(val & (d <= radius * 2.4), np.exp(-(d * d) / sig2), 0.0)
            raw = np.maximum(0.0, ct - 0.03)
            ws = np.sum(w, axis=1)
            occ[s:e] = np.where(ws > 1e-8, np.sum(raw * w, axis=1) / np.maximum(ws, 1e-8), 0.0)
        return np.clip(occ, 0.0, 1.0)

    occ = (0.30 * occ_scale(0.015, 14, 0.006) + 0.35 * occ_scale(0.048, 18, 0.018) + 0.35 * occ_scale(0.125, 22, 0.036)) * strength
    ao = np.clip(1.0 - np.clip(occ * 2.0, 0.0, 0.58), 0.42, 1.0)
    for _ in range(2):
        ao = np.where(has_nbr, 0.55 * ao + 0.45 * (W @ ao), ao)
    stops = np.array([0.42, 0.74, 1.00])
    ramp = np.vstack([dark_srgb, mid_srgb, hi_srgb]) / 255.0
    srgb = np.clip(np.column_stack([np.interp(ao, stops, ramp[:, c]) for c in range(3)]), 0.0, 1.0)
    return srgb, np.power(srgb, 2.2)


def add_garment_clearance_and_rim(pos, norms, tris, body_tree, body_pos, body_norms, min_gap=0.0022):
    """Push any tight garment vertex smoothly outward above BodySkin (zero pokethrough!)."""
    dists, ni = body_tree.query(pos, k=1, workers=-1)
    rel = pos - body_pos[ni]
    signed = np.sum(rel * body_norms[ni], axis=1)
    push = np.where((signed < min_gap) & (dists < 0.025), min_gap - signed, 0.0)
    out_p = pos + body_norms[ni] * push[:, None]
    tris_o, norms_o = compute_smooth_normals(out_p, tris)
    return out_p, norms_o, tris_o


def close_hairline_temple_gaps(pos, fq_pos, body_tree, body_pos, body_norms):
    """Pull hairline boundary verts in the front-temple zone smoothly onto the skull to eliminate daylight gaps."""
    edge_cnt = {}
    nbrs = [set() for _ in range(len(pos))]
    for q in fq_pos:
        for k in range(4):
            a, b = int(q[k]), int(q[(k + 1) % 4])
            ek = (a, b) if a < b else (b, a)
            edge_cnt[ek] = edge_cnt.get(ek, 0) + 1
            nbrs[a].add(b)
            nbrs[b].add(a)
    bverts = set()
    for (a, b), c in edge_cnt.items():
        if c == 1:
            bverts.add(a)
            bverts.add(b)
    if not bverts:
        return pos

    out = pos.copy()
    dists, ni = body_tree.query(pos, k=1, workers=-1)
    pulled = {}
    for vi in bverts:
        p = pos[vi]
        if 1.54 <= p[1] <= 1.69 and p[2] > -0.025 and 0.0045 < dists[vi] < 0.028:
            target = body_pos[ni[vi]] + body_norms[ni[vi]] * 0.0022
            delta = target - p
            out[vi] = target
            pulled[vi] = delta

    # Softly blend 1-ring neighbors by 45% for smooth temple contour
    if pulled:
        blend_acc = {}
        blend_cnt = {}
        for vi, d in pulled.items():
            for nb in nbrs[vi]:
                if nb in pulled:
                    continue
                if nb in blend_acc:
                    blend_acc[nb] += d
                    blend_cnt[nb] += 1
                else:
                    blend_acc[nb] = d.copy()
                    blend_cnt[nb] = 1
        for nb, acc in blend_acc.items():
            out[nb] += (acc / blend_cnt[nb]) * 0.45
    print(f'   Hairline temple snap: closed {len(pulled)} boundary verts')
    return out


def extract_boundary_uv_segments(fq_pos, fq_uv, uvs, pos, y_min_keep=None, y_max_keep=None):
    """Return list of ((u0, v0), (u1, v1)) UV boundary edges (waist/leg hems) in image-UV space (u, 1-v)."""
    edge_info = {}
    for fi in range(len(fq_pos)):
        qp, qt = fq_pos[fi], fq_uv[fi]
        for k in range(4):
            a, b = int(qp[k]), int(qp[(k + 1) % 4])
            ta, tb = int(qt[k]), int(qt[(k + 1) % 4])
            ek = (a, b) if a < b else (b, a)
            edge_info.setdefault(ek, []).append((ta, tb, a, b))
    segs = []
    for entries in edge_info.values():
        if len(entries) != 1:
            continue
        ta, tb, a, b = entries[0]
        ym = 0.5 * (pos[a, 1] + pos[b, 1])
        if y_min_keep is not None and ym < y_min_keep:
            continue
        if y_max_keep is not None and ym > y_max_keep:
            continue
        ua, va = uvs[ta]
        ub, vb = uvs[tb]
        # Skip wrapping seam edges
        if abs(ua - ub) > 0.25 or abs(va - vb) > 0.25:
            continue
        segs.append(((float(ua), float(1.0 - va)), (float(ub), float(1.0 - vb))))
    return segs


# ============================================================
# 5. STUDIO-PHOTOGRAPHIC MULTI-MAP PBR TEXTURE PIPELINE (v5)
# ============================================================

def height_to_normal_png(height, strength, out_path):
    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(height)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([(nx / nlen) * 0.5 + 0.5, (ny / nlen) * 0.5 + 0.5, (nz / nlen) * 0.5 + 0.5], axis=-1)
    Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8)).save(out_path, format='PNG')


def normal_rgb_to_height_grad(img_arr):
    """Extract tangent-space (nx, ny) from an RGB normal map array in [0,1]."""
    nx = img_arr[:, :, 0] * 2.0 - 1.0
    ny = img_arr[:, :, 1] * 2.0 - 1.0
    nz = np.maximum(img_arr[:, :, 2] * 2.0 - 1.0, 0.1)
    return nx / nz, ny / nz


def combine_normal_png(base_nrm_arr, add_height, add_strength, out_path):
    """Blend an existing artist RGB normal map with procedural micro-detail height normals."""
    bnx, bny = normal_rgb_to_height_grad(base_nrm_arr)
    gx = np.roll(add_height, -1, axis=1) - np.roll(add_height, 1, axis=1)
    gy = np.roll(add_height, -1, axis=0) - np.roll(add_height, 1, axis=0)
    nx = bnx - gx * add_strength
    ny = bny + gy * add_strength
    nz = np.ones_like(add_height)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([(nx / nlen) * 0.5 + 0.5, (ny / nlen) * 0.5 + 0.5, (nz / nlen) * 0.5 + 0.5], axis=-1)
    Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8)).save(out_path, format='PNG')


def dilate_rgba_colors(rgba_u8, iters=6, alpha_thresh=14):
    """Push RGB colors outward into transparent pixels to prevent dark fringe halos in WebGL."""
    arr = rgba_u8.astype(np.float32).copy()
    mask = arr[:, :, 3] > alpha_thresh
    if np.all(mask) or not np.any(mask):
        return rgba_u8
    rgb = arr[:, :, :3].copy()
    for _ in range(iters):
        mf = mask.astype(np.float32)
        num_r = ndimage.uniform_filter(rgb[:, :, 0] * mf, size=3, mode='nearest')
        num_g = ndimage.uniform_filter(rgb[:, :, 1] * mf, size=3, mode='nearest')
        num_b = ndimage.uniform_filter(rgb[:, :, 2] * mf, size=3, mode='nearest')
        den = ndimage.uniform_filter(mf, size=3, mode='nearest')
        fill = (~mask) & (den > 1e-4)
        if not np.any(fill):
            break
        rgb[:, :, 0] = np.where(fill, num_r / np.maximum(den, 1e-5), rgb[:, :, 0])
        rgb[:, :, 1] = np.where(fill, num_g / np.maximum(den, 1e-5), rgb[:, :, 1])
        rgb[:, :, 2] = np.where(fill, num_b / np.maximum(den, 1e-5), rgb[:, :, 2])
        mask |= fill
    out = rgba_u8.copy()
    out[:, :, :3] = np.clip(rgb + 0.5, 0, 255).astype(np.uint8)
    return out


def splat_body_uv_mask(body_p, body_uv, weights, size=1024, blur_sigma=2.0):
    """Splat vertex weights cleanly into image-UV space (u, 1-v) without hardcoded UV boxes."""
    grid = np.zeros((size, size), dtype=np.float32)
    cnt = np.zeros((size, size), dtype=np.float32)
    px = np.clip(np.rint(body_uv[:, 0] * (size - 1)).astype(np.int32), 0, size - 1)
    py = np.clip(np.rint((1.0 - body_uv[:, 1]) * (size - 1)).astype(np.int32), 0, size - 1)
    w = weights.astype(np.float32)
    np.add.at(grid, (py, px), w)
    np.add.at(cnt, (py, px), 1.0)
    # Dilate sparse vertex hits smoothly to fill UV triangles
    g_s = ndimage.gaussian_filter(grid, sigma=max(blur_sigma, 1.5))
    c_s = ndimage.gaussian_filter(cnt, sigma=max(blur_sigma, 1.5))
    val = np.where(c_s > 1e-5, g_s / np.maximum(c_s, 1e-5), 0.0)
    return np.clip(val, 0.0, 1.0)


def splat_face_landmarks_uv(body_p, body_uv, body_norms, eye_p, brow_p, hair_p, size=1024):
    """Compute exact UV-space anatomical masks for skin albedo, roughness & micro-normal sculpting."""
    # Find head landmarks from posed geometry (Y up, Z forward)
    head_mask = body_p[:, 1] > 1.48
    face_mask = head_mask & (body_p[:, 2] > 0.04) & (np.abs(body_p[:, 0]) < 0.09)
    nose_idx = np.nonzero(face_mask)[0][int(np.argmax(body_p[face_mask, 2]))]
    nose_p = body_p[nose_idx]
    ny_t, nz_t = float(nose_p[1]), float(nose_p[2])
    nx_t = float(nose_p[0])

    # Eye centers (split left/right around head center x)
    ex_mid = float(eye_p[:, 0].mean())
    eye_l = eye_p[eye_p[:, 0] < ex_mid].mean(axis=0)
    eye_r = eye_p[eye_p[:, 0] >= ex_mid].mean(axis=0)
    eye_y = 0.5 * (float(eye_l[1]) + float(eye_r[1]))
    eye_z = 0.5 * (float(eye_l[2]) + float(eye_r[2]))

    # Body vertex attributes
    bx, by, bz = body_p[:, 0], body_p[:, 1], body_p[:, 2]
    is_front_face = (by > ny_t - 0.095) & (by < ny_t + 0.115) & (bz > eye_z - 0.035)

    # 1. Lips mask (centered on nose x, cleanly below nose tip)
    dx_lip = (bx - nx_t) / 0.029
    dy_lip = (by - (ny_t - 0.033)) / 0.0155
    r_lip = np.sqrt(dx_lip * dx_lip + dy_lip * dy_lip)
    w_lips = np.where(is_front_face & (bz > eye_z + 0.005), smoothstep(1.25, 0.45, r_lip), 0.0)
    # Lip seam line (darkened slightly at mouth parting)
    w_lip_seam = np.where(
        is_front_face & (bz > eye_z + 0.01),
        smoothstep(0.0045, 0.0, np.abs(by - (ny_t - 0.033 + 0.0018 * (dx_lip * dx_lip)))) * smoothstep(1.05, 0.25, np.abs(dx_lip)),
        0.0,
    )

    # 2. Cheeks & Nose tip rose warmth
    d_cl = np.hypot((bx - (eye_l[0] - 0.006)) / 0.032, (by - (ny_t - 0.005)) / 0.026)
    d_cr = np.hypot((bx - (eye_r[0] + 0.006)) / 0.032, (by - (ny_t - 0.005)) / 0.026)
    w_cheeks = np.where(is_front_face, np.maximum(smoothstep(1.25, 0.15, d_cl), smoothstep(1.25, 0.15, d_cr)), 0.0)
    d_nt = np.sqrt(((bx - nx_t) / 0.019) ** 2 + ((by - ny_t) / 0.017) ** 2 + ((bz - nz_t) / 0.025) ** 2)
    w_nose_tip = smoothstep(1.3, 0.25, d_nt)
    w_nose_bridge = np.where(
        is_front_face & (by >= ny_t - 0.005) & (by <= eye_y + 0.012),
        smoothstep(0.014, 0.003, np.abs(bx - nx_t)) * smoothstep(eye_z - 0.01, nz_t - 0.012, bz),
        0.0,
    )

    # 3. Eye sockets / orbital shadow / upper tightline
    d_el = np.hypot((bx - eye_l[0]) / 0.026, (by - eye_l[1]) / 0.017)
    d_er = np.hypot((bx - eye_r[0]) / 0.026, (by - eye_r[1]) / 0.017)
    w_orbital = np.where(is_front_face & (bz > eye_z - 0.015), np.maximum(smoothstep(1.35, 0.45, d_el), smoothstep(1.35, 0.45, d_er)), 0.0)
    # Upper eyelid rim tightline (just above eye center along upper lash edge)
    d_tl_l = np.hypot((bx - eye_l[0]) / 0.017, (by - (eye_l[1] + 0.0055)) / 0.0042)
    d_tl_r = np.hypot((bx - eye_r[0]) / 0.017, (by - (eye_r[1] + 0.0055)) / 0.0042)
    w_tightline = np.where(is_front_face & (bz > eye_z - 0.008), np.maximum(smoothstep(1.25, 0.35, d_tl_l), smoothstep(1.25, 0.35, d_tl_r)), 0.0)

    # 4. Forehead & Chin specular zone
    w_forehead = np.where(is_front_face & (by > eye_y + 0.018) & (by < eye_y + 0.088), smoothstep(0.056, 0.012, np.abs(bx - nx_t)), 0.0)
    w_chin = np.where(is_front_face, smoothstep(0.028, 0.005, np.hypot(bx - nx_t, by - (ny_t - 0.062))), 0.0)

    # 5. Under-brow shadow (exact proximity to placed eyebrow vertices)
    brow_tree = cKDTree(brow_p)
    d_brow, _ = brow_tree.query(body_p, k=1, workers=-1)
    w_under_brow = np.where(is_front_face, smoothstep(0.0105, 0.0018, d_brow), 0.0)

    # Hair-covered scalp shadow strictly on top skull/back (NEVER paints dark ring on cheeks/jaw under a bob!)
    hair_tree = cKDTree(hair_p)
    d_hair, _ = hair_tree.query(body_p, k=1, workers=-1)
    scalp_only = (by > 1.635) | (bz < 0.01)
    w_under_hair = np.where(scalp_only & (by > 1.50), smoothstep(0.014, 0.0025, d_hair), 0.0)
    w_hairline_band = np.where(scalp_only & (by > 1.54), smoothstep(0.011, 0.0015, np.abs(d_hair - 0.004)), 0.0)
    # Restrict old buzz-cut stubble erase softly to upper scalp/temples (never touching lower nape or face!)
    w_old_scalp = np.where(
        (by > eye_y + 0.048) | ((by > 1.565) & (bz < eye_z - 0.045)),
        smoothstep(eye_y + 0.044, eye_y + 0.072, np.where(bz < eye_z - 0.045, eye_y + 0.078, by)),
        0.0,
    ) * smoothstep(0.065, 0.008, d_hair)

    # 7. Shoulders / collarbones / nose bridge freckle zone
    w_body_freckle = np.maximum(
        np.where((by > 1.38) & (by < 1.50) & (np.abs(bx) < 0.21) & (bz > -0.05), smoothstep(0.05, 0.14, np.abs(body_norms[:, 1]) + np.maximum(body_norms[:, 2], 0) * 0.4), 0.0),
        np.maximum(w_cheeks * 0.95, w_nose_bridge * 1.1),
    )

    # 8. Knees, elbows, ears, fingernails/toenails warmth + upper-body harmonization & portrait contouring
    w_knees = smoothstep(0.065, 0.015, np.abs(by - 0.48)) * smoothstep(0.02, 0.07, bz)
    w_elbows = smoothstep(0.055, 0.015, np.abs(by - 1.14)) * smoothstep(0.16, 0.24, np.abs(bx)) * smoothstep(0.0, -0.06, bz)
    w_ears = np.where((by > eye_y - 0.038) & (by < eye_y + 0.025) & (np.abs(bx) > 0.062) & (bz < eye_z - 0.02), 1.0, 0.0)
    w_extremities = smoothstep(0.86, 0.80, by) * smoothstep(0.14, 0.20, np.abs(bx)) * smoothstep(0.76, 0.82, by)
    w_upper_body = smoothstep(0.95, 1.15, by)
    w_limbs = smoothstep(1.52, 1.44, by)
    d_sc_l = np.hypot((bx - (eye_l[0] - 0.012)) / 0.028, (by - (ny_t - 0.028)) / 0.020)
    d_sc_r = np.hypot((bx - (eye_r[0] + 0.012)) / 0.028, (by - (ny_t - 0.028)) / 0.020)
    w_cheek_contour = np.where(is_front_face, np.maximum(smoothstep(1.2, 0.2, d_sc_l), smoothstep(1.2, 0.2, d_sc_r)), 0.0)
    w_collarbone = np.where(
        (by > 1.405) & (by < 1.485) & (np.abs(bx) < 0.13) & (bz > 0.01),
        smoothstep(0.035, 0.0, np.abs(by - 1.442)) * smoothstep(0.13, 0.02, np.abs(bx)) * smoothstep(0.0, 0.55, np.abs(body_norms[:, 1]) + 0.1),
        0.0,
    )

    keys = {
        'lips': (w_lips, 2.2),
        'lip_seam': (w_lip_seam, 1.4),
        'cheeks': (w_cheeks, 3.8),
        'cheek_contour': (w_cheek_contour, 3.6),
        'nose_tip': (w_nose_tip, 2.8),
        'nose_bridge': (w_nose_bridge, 2.4),
        'orbital': (w_orbital, 3.0),
        'tightline': (w_tightline, 1.4),
        'forehead': (w_forehead, 3.5),
        'chin': (w_chin, 2.8),
        'under_brow': (w_under_brow, 2.2),
        'under_hair': (w_under_hair, 2.8),
        'hairline_band': (w_hairline_band, 3.2),
        'old_scalp': (w_old_scalp, 3.8),
        'freckle_zone': (w_body_freckle, 3.5),
        'ears': (w_ears, 3.0),
        'upper_body': (w_upper_body, 4.0),
        'limbs': (w_limbs, 3.5),
        'collarbone': (w_collarbone, 3.2),
        'joints': (np.clip(w_knees + w_elbows + w_ears * 0.95 + w_extremities * 0.5, 0.0, 1.0), 3.6),
    }
    return {k: splat_body_uv_mask(body_p, body_uv, w, size=size, blur_sigma=sig) for k, (w, sig) in keys.items()}


def build_aperiodic_skin_detail(size=512, out_path=''):
    """Domain-warped dual-scale periodic Voronoi cellular pore map (R,G=normal, B=micro-cavity/melanin). ZERO sine stripes!"""
    rng = np.random.default_rng(314)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float64) / size

    # Gentle periodic fBm domain warp (0.0018 = organic pore jitter, ZERO swirling fingerprint ripples!)
    wx = ndimage.gaussian_filter(rng.standard_normal((size, size)), sigma=8.0, mode='wrap')
    wy = ndimage.gaussian_filter(rng.standard_normal((size, size)), sigma=8.0, mode='wrap')
    wx = (wx / max(wx.std(), 1e-6)) * 0.0018
    wy = (wy / max(wy.std(), 1e-6)) * 0.0018
    ux = (xx + wx) % 1.0
    uy = (yy + wy) % 1.0
    q = np.column_stack([ux.ravel(), uy.ravel()])

    def vor_layer(n_pts, seed):
        r2 = np.random.default_rng(seed)
        pts = r2.random((n_pts, 2))
        tiled = np.vstack([pts + np.array([ox, oy]) for ox in (-1.0, 0.0, 1.0) for oy in (-1.0, 0.0, 1.0)])
        tree = cKDTree(tiled)
        d, _ = tree.query(q, k=2, workers=-1)
        sc = math.sqrt(n_pts)
        d1 = d[:, 0].reshape(size, size) * sc
        edge = (d[:, 1] - d[:, 0]).reshape(size, size) * sc
        pores = -np.exp(-((d1 / 0.22) ** 2))
        furrows = -np.exp(-((edge / 0.14) ** 2))
        return pores, furrows

    p1, f1 = vor_layer(2200, 11)
    p2, f2 = vor_layer(5800, 29)
    micro_grain = ndimage.gaussian_filter(rng.standard_normal((size, size)), sigma=0.75, mode='wrap') * 0.10
    h = p1 * 0.56 + f1 * 0.22 + p2 * 0.36 + f2 * 0.16 + micro_grain

    # Tangent-space normal (R, G) — natural delicate dermal relief
    gx = np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
    gy = np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
    nx, ny, nz = -gx * 1.15, gy * 1.15, np.ones_like(h)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    rn = np.clip((nx / nlen) * 0.5 + 0.5, 0.0, 1.0)
    gn = np.clip((ny / nlen) * 0.5 + 0.5, 0.0, 1.0)

    # Organic micro-cavity & micro-melanin tonal relief (B channel: 0.5 neutral, pores darker < 0.5)
    melanin = ndimage.gaussian_filter(rng.standard_normal((size, size)), sigma=2.8, mode='wrap')
    melanin = (melanin / max(melanin.std(), 1e-6)) * 0.06
    cavity = np.clip(0.5 + (p1 * 0.14 + p2 * 0.08 + f1 * 0.04) + melanin, 0.08, 0.92)

    rgb = np.stack([rn, gn, cavity], axis=-1)
    Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB').save(out_path, format='PNG')


def prepare_textures(body_p, body_uv, body_norms, eye_p, brow_p, hair_p, shorts_hem_uv_segs):
    os.makedirs(MODELS_DIR, exist_ok=True)
    rng = np.random.default_rng(42)

    # ------------------------------------------------------------
    # 1. 4K PHOTOGRAPHIC LIVING SKIN (natural_makeup + subtle freckles + Aksel fine-pore SPEC + tri-channel detail)
    # ------------------------------------------------------------
    nat_src = os.path.join(REAL_DIR, 'skins/toigo_light_skin_with_natural_makeup/young_lightskinned_female_diffuse4.png')
    frk_src = os.path.join(REAL_DIR, 'skins/toigo_light_skin_female_freckles/young_lightskinned_female_diffuse_freckles.png')
    nat_4k = np.asarray(Image.open(nat_src).convert('RGB').resize((4096, 4096), Image.LANCZOS), dtype=np.float32) / 255.0
    frk_4k = np.asarray(Image.open(frk_src).convert('RGB').resize((4096, 4096), Image.LANCZOS), dtype=np.float32) / 255.0
    skin_arr = nat_4k * 0.70 + frk_4k * 0.30

    # Compute exact UV-space anatomical masks at 1024 then upscale smoothly to 2048/4096
    m1k = splat_face_landmarks_uv(body_p, body_uv, body_norms, eye_p, brow_p, hair_p, size=1024)

    def up_mask(name, sz):
        return np.asarray(
            Image.fromarray(np.clip(m1k[name] * 255.0, 0, 255).astype(np.uint8)).resize((sz, sz), Image.BICUBIC),
            dtype=np.float32,
        ) / 255.0

    # Sample clean warm forehead skin swatch
    fh_m = up_mask('forehead', 4096)
    fh_vals = skin_arr[fh_m > 0.45]
    forehead_tone = np.percentile(fh_vals, 55, axis=0) if len(fh_vals) > 50 else np.array([0.84, 0.71, 0.62], dtype=np.float32)

    # Smooth buzz-cut stubble strictly underneath bob cap
    old_scalp = up_mask('old_scalp', 4096)
    under_hair = up_mask('under_hair', 4096)
    hairline = up_mask('hairline_band', 4096)
    erase_stubble = np.clip(old_scalp * 0.90, 0.0, 1.0)
    skin_arr = skin_arr * (1.0 - erase_stubble[:, :, None]) + forehead_tone[None, None, :] * erase_stubble[:, :, None]
    skin_arr = skin_arr * (1.0 - (under_hair * 0.22)[:, :, None]) + np.array([0.32, 0.22, 0.16], dtype=np.float32)[None, None, :] * (under_hair * 0.22)[:, :, None]
    skin_arr = skin_arr * (1.0 - (hairline * 0.10)[:, :, None]) + np.array([0.38, 0.26, 0.19], dtype=np.float32)[None, None, :] * (hairline * 0.10)[:, :, None]

    # Harmonize upper-body/face overly pale ivory highlights to match the warm living peach of the thighs
    upper_m = up_mask('upper_body', 4096)
    lum_s = 0.299 * skin_arr[:, :, 0] + 0.587 * skin_arr[:, :, 1] + 0.114 * skin_arr[:, :, 2]
    ivory_hi = smoothstep(0.58, 0.80, lum_s) * upper_m
    warm_factor = np.array([0.95, 0.905, 0.87], dtype=np.float32)[None, None, :]
    skin_arr = skin_arr * (1.0 - (ivory_hi * 0.58)[:, :, None]) + (skin_arr * warm_factor) * (ivory_hi * 0.58)[:, :, None]

    # Slightly warm hands so foreground hands match the warm thighs cleanly in Thigh view
    hands_m = splat_body_uv_mask(
        body_p, body_uv,
        smoothstep(0.92, 0.84, body_p[:, 1]) * smoothstep(0.12, 0.20, np.abs(body_p[:, 0])) * smoothstep(0.72, 0.80, body_p[:, 1]),
        size=1024, blur_sigma=3.0,
    )
    hands_4k = np.asarray(Image.fromarray(np.clip(hands_m * 255.0, 0, 255).astype(np.uint8)).resize((4096, 4096), Image.BICUBIC), dtype=np.float32) / 255.0
    skin_arr = skin_arr * (1.0 - (hands_4k * 0.12)[:, :, None]) + (skin_arr * np.array([0.96, 0.88, 0.83], dtype=np.float32)[None, None, :]) * (hands_4k * 0.12)[:, :, None]

    # Healthy warm living dermal balance (zero tattoos stamped on skin!)
    skin_arr = np.clip((skin_arr - 0.5) * 1.06 + 0.495, 0.0, 1.0)
    skin_arr[:, :, 0] = np.clip(skin_arr[:, :, 0] * 1.025, 0.0, 1.0)
    skin_arr[:, :, 1] = np.clip(skin_arr[:, :, 1] * 0.995, 0.0, 1.0)
    skin_arr[:, :, 2] = np.clip(skin_arr[:, :, 2] * 0.965, 0.0, 1.0)

    # Capillary rose warmth on cheeks, nose tip, ears, knees, elbows & fingertips
    rose_m = np.clip(
        up_mask('cheeks', 4096) * 0.09 + up_mask('nose_tip', 4096) * 0.11 + up_mask('ears', 4096) * 0.16 + up_mask('joints', 4096) * 0.07,
        0.0, 0.22,
    )
    rose_col = np.array([0.76, 0.43, 0.39], dtype=np.float32)
    skin_arr = skin_arr * (1.0 - rose_m[:, :, None]) + rose_col[None, None, :] * rose_m[:, :, None]

    # Subtle sub-malar cheek & collarbone sculptural hollows
    contour_m = np.clip(up_mask('cheek_contour', 4096) * 0.06 + up_mask('collarbone', 4096) * 0.085, 0.0, 0.12)
    contour_col = np.array([0.52, 0.37, 0.30], dtype=np.float32)
    skin_arr = skin_arr * (1.0 - contour_m[:, :, None]) + contour_col[None, None, :] * contour_m[:, :, None]

    # Soft orbital taupe depth + upper lash tightline + under-brow tint
    orb_m = up_mask('orbital', 4096) * 0.09
    skin_arr = skin_arr * (1.0 - orb_m[:, :, None]) + np.array([0.46, 0.35, 0.30], dtype=np.float32)[None, None, :] * orb_m[:, :, None]
    tl_m = up_mask('tightline', 4096) * 0.46
    skin_arr = skin_arr * (1.0 - tl_m[:, :, None]) + np.array([0.16, 0.10, 0.08], dtype=np.float32)[None, None, :] * tl_m[:, :, None]
    ub_m = up_mask('under_brow', 4096) * 0.07
    skin_arr = skin_arr * (1.0 - ub_m[:, :, None]) + np.array([0.38, 0.29, 0.23], dtype=np.float32)[None, None, :] * ub_m[:, :, None]

    # Natural dusty-rose vermilion lips with vertical creases & parting seam
    lips_m = up_mask('lips', 4096)
    lip_seam = up_mask('lip_seam', 4096)
    yy_4k, xx_4k = np.mgrid[0:4096, 0:4096].astype(np.float32)
    lip_grooves = np.sin(yy_4k * 0.85 + np.sin(xx_4k * 0.22) * 1.4) * 0.5 + 0.5
    lip_col = np.array([0.65, 0.35, 0.36], dtype=np.float32)
    lm_eff = np.clip(lips_m * 0.22, 0.0, 0.28)
    skin_arr = skin_arr * (1.0 - lm_eff[:, :, None]) + lip_col[None, None, :] * lm_eff[:, :, None]
    skin_arr = skin_arr * (1.0 - (lip_seam * 0.34)[:, :, None]) + np.array([0.26, 0.11, 0.12], dtype=np.float32)[None, None, :] * (lip_seam * 0.34)[:, :, None]
    skin_arr = np.clip(skin_arr - (lips_m * lip_grooves * 0.022)[:, :, None], 0.0, 1.0)

    # Subtle capillary/micro-melanin skin life grain across entire body
    macro_mottle = ndimage.gaussian_filter(rng.standard_normal((512, 512)), sigma=3.2)
    macro_mottle = np.asarray(Image.fromarray(np.clip(macro_mottle * 70 + 128, 0, 255).astype(np.uint8)).resize((4096, 4096), Image.BILINEAR), dtype=np.float32)
    mottle = (macro_mottle - 128.0) / 128.0
    skin_arr = np.clip(skin_arr + mottle[:, :, None] * np.array([0.014, 0.008, 0.006], dtype=np.float32)[None, None, :], 0.0, 1.0)

    skin_out = os.path.join(MODELS_DIR, 'studio-skin-diffuse.jpg')
    Image.fromarray(np.clip(skin_arr * 255.0 + 0.5, 0, 255).astype(np.uint8)).save(
        skin_out, format='JPEG', quality=92, subsampling=0
    )

    # Load fine micro-pore high-pass ONLY from Aksel_Skin_SPEC.png (ZERO male chest hair, scars, or 6-pack abs!)
    aksel_spec_path = os.path.join(REAL_DIR, 'skins/mindfront_aksel_skin/Aksel_Skin_SPEC.png')
    aspec = np.asarray(Image.open(aksel_spec_path).convert('L').resize((2048, 2048), Image.LANCZOS), dtype=np.float64) / 255.0
    aspec_hp = np.clip(ndimage.gaussian_filter(aspec, sigma=0.65) - ndimage.gaussian_filter(aspec, sigma=2.1), -0.06, 0.06)

    # 2K feminine dermal normal map + fine Aksel pore micro-relief + vertical lip micro-grooves
    skin_2k = np.asarray(Image.fromarray(np.clip(skin_arr * 255.0, 0, 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS), dtype=np.float64) / 255.0
    lum_2k = 0.299 * skin_2k[:, :, 0] + 0.587 * skin_2k[:, :, 1] + 0.114 * skin_2k[:, :, 2]
    hp = ndimage.gaussian_filter(lum_2k, sigma=1.1) - ndimage.gaussian_filter(lum_2k, sigma=2.4)
    limb_atten = 1.0 - 0.50 * up_mask('limbs', 2048).astype(np.float64)
    hp = hp * limb_atten
    lips_2k = up_mask('lips', 2048)
    lip_g2k = np.asarray(Image.fromarray(np.clip(lip_grooves * 255.0, 0, 255).astype(np.uint8)).resize((2048, 2048), Image.BILINEAR), dtype=np.float64) / 255.0
    skin_nrm_out = os.path.join(MODELS_DIR, 'studio-skin-normal.png')
    height_to_normal_png(hp * 0.95 + aspec_hp * 0.35 * limb_atten - lips_2k * lip_g2k * 0.036, strength=3.4, out_path=skin_nrm_out)

    # 2K anatomically mapped skin roughness modulated by high-pass micro-pore specular variation
    rough = np.full((2048, 2048), 0.59, dtype=np.float32)
    rough = rough - up_mask('forehead', 2048) * 0.14
    rough = rough - up_mask('chin', 2048) * 0.13
    rough = rough - up_mask('cheeks', 2048) * 0.20
    rough = rough - up_mask('nose_bridge', 2048) * 0.21
    rough = rough - up_mask('nose_tip', 2048) * 0.21
    rough = rough - up_mask('orbital', 2048) * 0.26
    r_lips = up_mask('lips', 2048)
    rough = rough * (1.0 - r_lips) + (0.26 + lip_g2k.astype(np.float32) * 0.10) * r_lips
    rough = np.clip(rough - (aspec_hp * 0.95).astype(np.float32), 0.22, 0.72)
    skin_rough_out = os.path.join(MODELS_DIR, 'studio-skin-roughness.jpg')
    Image.fromarray(np.clip(rough * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L').save(
        skin_rough_out, format='JPEG', quality=89
    )

    # 512px aperiodic tri-channel micro-skin detail map (R,G=normal, B=micro-cavity/melanin; ZERO sine stripes!)
    skin_detail_out = os.path.join(MODELS_DIR, 'studio-skin-detail.png')
    build_aperiodic_skin_detail(size=512, out_path=skin_detail_out)

    # 1024px anatomical micro-pore strength mask (0.88 face T-zone/cheeks, 0.62 neck/collarbones/hands, 0.30 smooth limbs/thighs!)
    dm = np.full((1024, 1024), 0.30, dtype=np.float32)
    neck_sh = splat_body_uv_mask(
        body_p, body_uv,
        smoothstep(1.34, 1.44, body_p[:, 1]) * smoothstep(1.58, 1.50, body_p[:, 1]) * smoothstep(0.26, 0.14, np.abs(body_p[:, 0])),
        size=1024, blur_sigma=4.0,
    )
    dm = np.maximum(dm, neck_sh * 0.62)
    dm = np.maximum(dm, hands_m * 0.58)
    face_hi = np.clip(
        m1k['nose_tip'] + m1k['nose_bridge'] + m1k['cheeks'] + m1k['forehead'] + m1k['chin'],
        0.0, 1.0,
    )
    dm = np.maximum(dm, face_hi * 0.88)
    dm = ndimage.gaussian_filter(dm, sigma=2.0)
    skin_dmask_out = os.path.join(MODELS_DIR, 'studio-skin-detail-mask.jpg')
    Image.fromarray(np.clip(dm * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L').save(
        skin_dmask_out, format='JPEG', quality=88
    )

    # ------------------------------------------------------------
    # 2. 2K WARM CHESTNUT INVERTED BOB HAIR (artist-baked Normal + Spec!)
    # ------------------------------------------------------------
    bob_dir = os.path.join(REAL_DIR, 'toigo_inverted_bob')
    h_im = Image.open(os.path.join(bob_dir, 'GoldenBlondHair.png')).convert('RGBA').resize((2048, 2048), Image.LANCZOS)
    ha = np.asarray(h_im, dtype=np.float64) / 255.0
    h_rgb_raw = ha[:, :, :3]
    h_alpha = ha[:, :, 3]
    h_lum = 0.299 * h_rgb_raw[:, :, 0] + 0.587 * h_rgb_raw[:, :, 1] + 0.114 * h_rgb_raw[:, :, 2]

    # Rich multi-tone warm chestnut-brunette with darker warm roots (top) and sunlit honey-caramel feathered tips (bottom)
    yy_h = np.linspace(0.0, 1.0, 2048)[:, None]
    root_dark = 1.0 - 0.34 * smoothstep(0.32, 0.0, yy_h)
    tip_warm = smoothstep(0.55, 0.96, yy_h)
    espresso = np.array([0.11, 0.072, 0.052])
    chestnut = np.array([0.33, 0.215, 0.145])
    caramel = np.array([0.52, 0.365, 0.240])
    ht = np.clip((h_lum * 1.15 - 0.15) * root_dark + tip_warm * 0.16, 0.0, 1.0)
    hair_rgb = np.where(
        ht[:, :, None] < 0.52,
        espresso[None, None, :] + (chestnut - espresso)[None, None, :] * (ht[:, :, None] / 0.52),
        chestnut[None, None, :] + (caramel - chestnut)[None, None, :] * ((ht[:, :, None] - 0.52) / 0.48),
    )
    hair_rgba_u8 = np.dstack([
        np.clip(hair_rgb * 255.0 + 0.5, 0, 255).astype(np.uint8),
        np.clip((h_alpha ** 1.05) * 255.0 + 0.5, 0, 255).astype(np.uint8),
    ])
    hair_rgba_u8 = dilate_rgba_colors(hair_rgba_u8, iters=12, alpha_thresh=14)
    hair_out = os.path.join(MODELS_DIR, 'studio-hair-diffuse.png')
    Image.fromarray(hair_rgba_u8, 'RGBA').save(hair_out, format='PNG', optimize=False)

    # Artist-baked hair normal & specular -> roughness
    hair_nrm_im = Image.open(os.path.join(bob_dir, 'BakedHairNORMAL.png')).convert('RGB').resize((2048, 2048), Image.LANCZOS)
    hair_nrm_out = os.path.join(MODELS_DIR, 'studio-hair-normal.png')
    hair_nrm_im.save(hair_nrm_out, format='PNG')
    hspec_arr = np.asarray(
        Image.open(os.path.join(bob_dir, 'BakedHair_spec.png')).convert('L').resize((1024, 1024), Image.LANCZOS),
        dtype=np.float64,
    ) / 255.0
    hair_rough = np.clip(0.72 - hspec_arr * 0.38, 0.30, 0.72)
    hair_rough_out = os.path.join(MODELS_DIR, 'studio-hair-roughness.jpg')
    Image.fromarray(np.clip(hair_rough * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L').save(
        hair_rough_out, format='JPEG', quality=88
    )

    # ------------------------------------------------------------
    # 3. 1K BALANCED FEATHERED INDIVIDUAL-HAIR EYEBROWS (eyebrow002)
    # ------------------------------------------------------------
    brow_im = Image.open(os.path.join(REAL_DIR, 'eyebrows/eyebrow002/eyebrow002.png')).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    ba = np.asarray(brow_im, dtype=np.float64) / 255.0
    b_alpha = ba[:, :, 3]
    # Gently enrich sparse outer-tail strands via soft sub-pixel alpha dilation blended 35%
    b_dil = ndimage.gaussian_filter(ndimage.maximum_filter(b_alpha, size=3), sigma=0.8)
    sparse_tail = (b_alpha > 0.06) & (b_alpha < 0.45)
    b_alpha = np.where(sparse_tail, np.clip(b_alpha * 0.65 + b_dil * 0.35, 0.0, 1.0), b_alpha)
    b_lum = 0.299 * ba[:, :, 0] + 0.587 * ba[:, :, 1] + 0.114 * ba[:, :, 2]
    # Crisp unsharp boost on individual hair fibers
    b_hp = b_lum - ndimage.gaussian_filter(b_lum, sigma=2.2)
    b_strand = np.clip(0.55 + b_hp * 3.8 + rng.standard_normal((1024, 1024)) * 0.04, 0.0, 1.0)
    b_dark = np.array([86.0, 64.0, 51.0]) / 255.0    # #564033 soft taupe-chestnut roots
    b_mid = np.array([115.0, 88.0, 71.0]) / 255.0    # #735847 warm brunette mid
    b_tip = np.array([140.0, 111.0, 92.0]) / 255.0   # #8C6F5C sunlit soft tips
    bt = np.clip(b_strand * 0.72 + (1.0 - b_alpha) * 0.35, 0.0, 1.0)
    b_rgb = np.where(
        bt[:, :, None] < 0.5,
        b_dark[None, None, :] + (b_mid - b_dark)[None, None, :] * (bt[:, :, None] / 0.5),
        b_mid[None, None, :] + (b_tip - b_mid)[None, None, :] * ((bt[:, :, None] - 0.5) / 0.5),
    )
    b_alpha_soft = np.clip(b_alpha * 1.08, 0.0, 0.94)
    brow_rgba_u8 = np.dstack([
        np.clip(b_rgb * 255.0 + 0.5, 0, 255).astype(np.uint8),
        np.clip(b_alpha_soft * 255.0 + 0.5, 0, 255).astype(np.uint8),
    ])
    brow_rgba_u8 = dilate_rgba_colors(brow_rgba_u8, iters=10, alpha_thresh=12)
    brow_out = os.path.join(MODELS_DIR, 'studio-brows-diffuse.png')
    Image.fromarray(brow_rgba_u8, 'RGBA').save(brow_out, format='PNG', optimize=False)
    brow_nrm_out = os.path.join(MODELS_DIR, 'studio-brows-normal.png')
    height_to_normal_png(b_alpha * 0.7 + (1.0 - b_lum) * b_alpha * 0.6, strength=3.4, out_path=brow_nrm_out)

    # ------------------------------------------------------------
    # 4. 1K LUMINOUS AMBER-CHESTNUT HAZEL EYES + IRIS STROMA NORMAL
    # ------------------------------------------------------------
    eye_im = Image.open(os.path.join(REAL_DIR, 'eyes/brown_eye.png')).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    ea = np.asarray(eye_im, dtype=np.float64) / 255.0
    e_rgb = ea[:, :, :3].copy()
    e_alpha = ea[:, :, 3].copy()
    yy_e, xx_e = np.mgrid[0:1024, 0:1024].astype(np.float64) / 1024.0
    eye_h = np.zeros((1024, 1024), dtype=np.float64)

    # Locate the two actual iris/pupil centers dynamically in the two quadrants
    for qx0, qx1, qy0, qy1 in [(0.48, 0.88, 0.08, 0.48), (0.08, 0.48, 0.48, 0.88)]:
        qmask = (xx_e >= qx0) & (xx_e <= qx1) & (yy_e >= qy0) & (yy_e <= qy1) & (e_alpha > 0.5)
        lum_q = 0.299 * e_rgb[:, :, 0] + 0.587 * e_rgb[:, :, 1] + 0.114 * e_rgb[:, :, 2]
        dark = qmask & (lum_q < 0.06)
        if not np.any(dark):
            continue
        ys_d, xs_d = np.nonzero(dark)
        icx, icy = xs_d.mean() / 1024.0, ys_d.mean() / 1024.0
        dr = np.hypot(xx_e - icx, yy_e - icy)
        ang = np.arctan2(yy_e - icy, xx_e - icx)
        # Smooth circular eyeball mask (never a rectangular quadrant crop!)
        eyeball_m = smoothstep(0.245, 0.185, dr) * (e_alpha > 0.5)
        # Iris band sits roughly r in [0.045, 0.114]
        iris_m = smoothstep(0.040, 0.056, dr) * smoothstep(0.118, 0.104, dr) * eyeball_m
        limbal = smoothstep(0.098, 0.110, dr) * smoothstep(0.124, 0.112, dr) * eyeball_m
        # Warm golden-hazel / honey-chestnut iris (eliminates dark mahogany red cast!)
        radial_fib = np.sin(ang * 44.0 + np.sin(ang * 13.0) * 1.6) * 0.5 + 0.5
        radial_fib2 = np.sin(ang * 92.0 - dr * 38.0) * 0.5 + 0.5
        fib = radial_fib * 0.65 + radial_fib2 * 0.35
        lifted = np.clip(e_rgb * np.array([0.96, 1.24, 1.18])[None, None, :] + fib[:, :, None] * np.array([0.048, 0.054, 0.020])[None, None, :], 0.0, 1.0)
        e_rgb = e_rgb * (1.0 - iris_m[:, :, None]) + lifted * iris_m[:, :, None]
        # Subtle crisp dark limbal ring around iris perimeter
        e_rgb = e_rgb * (1.0 - (limbal * 0.45)[:, :, None]) + np.array([0.07, 0.035, 0.022])[None, None, :] * (limbal * 0.45)[:, :, None]
        # Gentle upper-eyelid ambient occlusion crescent over top edge of eyeball (imgY smaller = UP!)
        top_ao = smoothstep(icy - 0.02, icy - 0.16, yy_e) * eyeball_m * 0.20
        e_rgb = e_rgb * (1.0 - top_ao[:, :, None])
        # Subtle concave iris dish + radial stroma micro-normals
        eye_h += (-smoothstep(0.116, 0.046, dr) * 0.55 + fib * iris_m * 0.20) * eyeball_m

    eye_rgba_u8 = np.dstack([
        np.clip(e_rgb * 255.0 + 0.5, 0, 255).astype(np.uint8),
        np.clip(e_alpha * 255.0 + 0.5, 0, 255).astype(np.uint8),
    ])
    eye_out = os.path.join(MODELS_DIR, 'studio-eyes-diffuse.png')
    Image.fromarray(eye_rgba_u8, 'RGBA').save(eye_out, format='PNG', optimize=True)
    eye_nrm_im = height_to_normal_png(ndimage.zoom(eye_h, 0.5, order=1), strength=2.4, out_path=os.path.join(MODELS_DIR, 'studio-eyes-normal.png'))
    eye_nrm_out = os.path.join(MODELS_DIR, 'studio-eyes-normal.png')
    _ = eye_nrm_im

    # ------------------------------------------------------------
    # 5. SOFT EVERYDAY FEATHERED EYELASHES (outer spiky tips attenuated)
    # ------------------------------------------------------------
    lash_im = Image.open(os.path.join(REAL_DIR, 'eyelashes/eyelashes02/eyelashes02.png')).convert('RGBA').resize((512, 512), Image.LANCZOS)
    la = np.asarray(lash_im, dtype=np.float64)
    la[:, :, 0] = np.clip(la[:, :, 0] * 0.65 + 26.0, 0, 255)
    la[:, :, 1] = np.clip(la[:, :, 1] * 0.55 + 18.0, 0, 255)
    la[:, :, 2] = np.clip(la[:, :, 2] * 0.50 + 14.0, 0, 255)
    # Softly taper outermost 18% of dramatic upper lash wing tips
    xx_l = np.linspace(0.0, 1.0, 512)[None, :]
    outer_taper = np.minimum(smoothstep(0.0, 0.18, xx_l), smoothstep(1.0, 0.82, xx_l))
    la[:, :, 3] = np.clip(la[:, :, 3] * (0.45 + 0.55 * outer_taper) * 0.88, 0.0, 255.0)
    lash_u8 = dilate_rgba_colors(la.astype(np.uint8), iters=8, alpha_thresh=10)
    lash_out = os.path.join(MODELS_DIR, 'studio-lashes-diffuse.png')
    Image.fromarray(lash_u8, 'RGBA').save(lash_out, format='PNG', optimize=True)

    # ------------------------------------------------------------
    # 6. 2K LUXURY MATTE INTERLOCK ACTIVEWEAR (NATIVE ARTIST UVs!)
    # ------------------------------------------------------------
    W = 2048
    yy_w, xx_w = np.mgrid[0:W, 0:W].astype(np.float64)
    uw = xx_w / W * 2.0 * math.pi
    vw = yy_w / W * 2.0 * math.pi
    # High-density luxury interlock jersey knit loops + subtle micro-heathered melange
    w_loop = np.sin(uw * 310.0) * 0.45 + np.sin(vw * 380.0 + np.sin(uw * 310.0) * 0.7) * 0.35
    w_diag = np.sin((uw * 190.0 + vw * 190.0)) * 0.16
    w_melange = ndimage.gaussian_filter(rng.standard_normal((1024, 1024)), sigma=1.1, mode='wrap')
    w_melange = np.asarray(Image.fromarray(np.clip(w_melange * 65 + 128, 0, 255).astype(np.uint8)).resize((W, W), Image.BILINEAR), dtype=np.float64)
    w_melange = (w_melange - 128.0) / 65.0
    knit_h = w_loop * 0.48 + w_diag * 0.22 + w_melange * 0.25
    knit_base = np.array([58.0, 51.0, 47.0])  # #3A332F luxury matte espresso-charcoal

    # A. SportsBra (native sport_bra01_norm.png seams attenuated 0.45x — zero abrupt front side-panel jump!)
    bra_norm_arr = np.asarray(
        Image.open(os.path.join(REAL_DIR, 'punkduck_sport_bra/sport_bra01_norm.png')).convert('RGB').resize((W, W), Image.LANCZOS),
        dtype=np.float64,
    ) / 255.0
    bra_norm_soft = np.clip(bra_norm_arr * 0.45 + 0.55 * np.array([0.5, 0.5, 1.0])[None, None, :], 0.0, 1.0)
    bnx, bny = normal_rgb_to_height_grad(bra_norm_soft)
    bra_seam_mag = np.clip(np.hypot(bnx, bny) * 2.2, 0.0, 1.0)
    bra_binding = (xx_w > W * 0.615).astype(np.float64)
    bra_base = np.array([59.0, 52.0, 48.0])  # #3B3430 uniform matte interlock knit
    bra_rgb = np.clip(
        bra_base[None, None, :] + knit_h[:, :, None] * 6.0 - (bra_seam_mag * 5.5)[:, :, None],
        26.0, 96.0,
    ).astype(np.uint8)
    bra_out = os.path.join(MODELS_DIR, 'studio-bra-diffuse.jpg')
    Image.fromarray(bra_rgb).save(bra_out, format='JPEG', quality=91, subsampling=0)
    bra_nrm_out = os.path.join(MODELS_DIR, 'studio-bra-normal.png')
    combine_normal_png(bra_norm_soft, knit_h, add_strength=0.42, out_path=bra_nrm_out)
    bra_rough = np.clip(0.86 - bra_binding * 0.04 + w_melange * 0.03 + bra_seam_mag * 0.03, 0.72, 0.93)
    bra_rough_im = Image.fromarray(np.clip(bra_rough * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L').resize((1024, 1024), Image.LANCZOS)
    bra_rough_out = os.path.join(MODELS_DIR, 'studio-bra-roughness.jpg')
    bra_rough_im.save(bra_rough_out, format='JPEG', quality=88)

    # B. BikerShorts (2.3x finer anti-aliased interlock knit matching bra scale — zero moiré grid banding!)
    ss_loop = np.sin(uw * 710.0) * 0.45 + np.sin(vw * 870.0 + np.sin(uw * 710.0) * 0.7) * 0.35
    ss_diag = np.sin((uw * 435.0 + vw * 435.0)) * 0.16
    ss_knit_h = ndimage.gaussian_filter(ss_loop * 0.48 + ss_diag * 0.22 + w_melange * 0.25, sigma=0.65, mode='wrap')

    ss_norm_arr = np.asarray(
        Image.open(os.path.join(REAL_DIR, 'clothes/female_sportsuit01/female_sportsuit01_normal.png')).convert('RGB').resize((W, W), Image.LANCZOS),
        dtype=np.float64,
    ) / 255.0
    ss_ao_arr = np.asarray(
        Image.open(os.path.join(REAL_DIR, 'clothes/female_sportsuit01/female_sportsuit01_ao.png')).convert('L').resize((W, W), Image.LANCZOS),
        dtype=np.float64,
    ) / 255.0
    ss_ao_soft = np.clip(0.68 + ss_ao_arr * 0.32, 0.68, 1.0)
    snx, sny = normal_rgb_to_height_grad(ss_norm_arr)
    ss_seam_mag = np.clip(np.hypot(snx, sny) * 2.0, 0.0, 1.0)

    # Crisp twin parallel double-needle topstitching along leg-hem & waist UV boundary segments
    stitch_im = Image.new('L', (W, W), 0)
    sdraw = ImageDraw.Draw(stitch_im)
    for (u0, v0), (u1, v1) in shorts_hem_uv_segs:
        x0, y0 = u0 * (W - 1), v0 * (W - 1)
        x1, y1 = u1 * (W - 1), v1 * (W - 1)
        sdraw.line([(x0, y0), (x1, y1)], fill=185, width=7)
    stitch_band = np.asarray(stitch_im, dtype=np.float64) / 255.0
    stitch_dist = ndimage.gaussian_filter(stitch_band, sigma=6.0)
    stitch_line = (
        np.exp(-((stitch_dist - 0.38) / 0.042) ** 2) * (0.45 + 0.55 * np.sin((uw + vw) * 260.0))
        + np.exp(-((stitch_dist - 0.16) / 0.040) ** 2) * (0.45 + 0.55 * np.sin((uw + vw) * 260.0 + 1.5))
    )
    stitch_line = np.clip(stitch_line, 0.0, 1.0) * (stitch_dist > 0.05)

    shorts_rgb = np.clip(
        (bra_base[None, None, :] + ss_knit_h[:, :, None] * 6.0 - (ss_seam_mag * 7.5)[:, :, None]) * ss_ao_soft[:, :, None]
        + stitch_line[:, :, None] * 17.0,
        24.0, 96.0,
    ).astype(np.uint8)
    shorts_out = os.path.join(MODELS_DIR, 'studio-shorts-diffuse.jpg')
    Image.fromarray(shorts_rgb).save(shorts_out, format='JPEG', quality=91, subsampling=0)
    shorts_nrm_out = os.path.join(MODELS_DIR, 'studio-shorts-normal.png')
    combine_normal_png(ss_norm_arr, ss_knit_h + stitch_line * 1.4 - stitch_dist * 0.35, add_strength=0.42, out_path=shorts_nrm_out)
    shorts_rough = np.clip(0.85 + w_melange * 0.03 + ss_seam_mag * 0.03 - stitch_line * 0.14, 0.70, 0.93)
    shorts_rough_im = Image.fromarray(np.clip(shorts_rough * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L').resize((1024, 1024), Image.LANCZOS)
    shorts_rough_out = os.path.join(MODELS_DIR, 'studio-shorts-roughness.jpg')
    shorts_rough_im.save(shorts_rough_out, format='JPEG', quality=88)

    all_paths = [
        skin_out, skin_nrm_out, skin_rough_out, skin_detail_out, skin_dmask_out,
        hair_out, hair_nrm_out, hair_rough_out,
        brow_out, brow_nrm_out,
        eye_out, eye_nrm_out,
        lash_out,
        bra_out, bra_nrm_out, bra_rough_out,
        shorts_out, shorts_nrm_out, shorts_rough_out,
    ]
    for p in all_paths:
        print(f'  Wrote {os.path.basename(p):32s} ({os.path.getsize(p) / 1024:7.1f} KB)')

    return (
        skin_arr.astype(np.float64),
        eye_rgba_u8.astype(np.float64) / 255.0,
        lash_u8.astype(np.float64) / 255.0,
        brow_rgba_u8.astype(np.float64) / 255.0,
        hair_rgba_u8.astype(np.float64) / 255.0,
        bra_rgb.astype(np.float64) / 255.0,
        shorts_rgb.astype(np.float64) / 255.0,
    )


def build_sculpted_porcelain_hair(body_p, body_n, body_tris, eye_p, head_mat):
    """Build a solid, seamless sculpted bisque-porcelain hair cap, twisted chignon bun, and antique-gold hair ring."""
    # Orthonormal head-local frame aligned with head_mat rotation (keeps hairline symmetric even with slight head turn)
    R_head = head_mat[:3, :3].astype(np.float64)
    # Re-orthonormalize via SVD to strip any numeric drift
    U, _, Vt = np.linalg.svd(R_head)
    R_head = U @ Vt
    if np.linalg.det(R_head) < 0:
        U[:, -1] *= -1
        R_head = U @ Vt
    R_inv = R_head.T

    # Estimate head center from eyeball midline height and upper skull bounds
    eye_center = eye_p.mean(axis=0)
    upper_mask = body_p[:, 1] > eye_center[1] - 0.015
    head_pts_local = (body_p[upper_mask] - eye_center[None, :]) @ R_inv.T
    skull_center_local = np.array([
        0.0,
        0.018,  # ~1.8 cm above eye midpoint
        0.5 * (float(np.percentile(head_pts_local[:, 2], 5)) + float(np.percentile(head_pts_local[:, 2], 95))) - 0.018,
    ])
    head_origin = eye_center + R_head @ skull_center_local

    # Transform all body vertices into head-local space: +X right, +Y up, +Z forward (face)
    lp = (body_p - head_origin[None, :]) @ R_inv.T
    ln = body_n @ R_inv.T

    # Smooth anatomical hairline curve in head-local coordinates (meters from skull center)
    # Ears sit near |lx| ~ 0.075, ly ~ -0.02..+0.02, lz ~ -0.02..+0.015
    abs_x = np.abs(lp[:, 0])
    ang = np.arctan2(abs_x, lp[:, 2])  # 0 = front (+Z), pi = back (-Z)
    # Lush classical Roman/chignon hairline: natural forehead sweep, gently curves to temple & down behind ears, full nape
    front_arch = 0.043 + 0.006 * smoothstep(0.0, 0.036, abs_x) - 0.015 * smoothstep(0.036, 0.072, abs_x)
    side_drop = -0.028 * smoothstep(0.92, 1.75, ang)
    nape_curve = -0.098 * smoothstep(1.75, 2.70, ang)
    hairline_y = front_arch + side_drop + nape_curve

    # Keep outer ears cleanly exposed while tucking hair softly down behind the ears to a graceful nape
    behind_ear_gate = (lp[:, 2] < 0.004) | (lp[:, 1] > 0.022 - 0.012 * smoothstep(0.042, 0.072, abs_x))
    in_hair = (
        (body_p[:, 1] > 1.542)
        & (lp[:, 1] >= hairline_y)
        & behind_ear_gate
    )

    tri_keep = in_hair[body_tris[:, 0]] & in_hair[body_tris[:, 1]] & in_hair[body_tris[:, 2]]
    raw_cap_tris = body_tris[tri_keep]

    # Weld UV-split seam vertices (especially back midline of MakeHuman base.obj!) before building cap topology
    used_v = np.unique(raw_cap_tris)
    raw_cap_lp = lp[used_v]
    raw_cap_ln = ln[used_v]
    raw_keys = np.round(raw_cap_lp * 10000.0).astype(np.int64)
    _, uniq_first, inv_weld = np.unique(raw_keys, axis=0, return_index=True, return_inverse=True)
    cap_lp = raw_cap_lp[uniq_first].copy()
    cap_ln = np.zeros_like(cap_lp)
    np.add.at(cap_ln, inv_weld, raw_cap_ln)
    cap_ln = normalize_vecs(cap_ln)
    orig_to_weld = {int(v): int(inv_weld[i]) for i, v in enumerate(used_v)}
    cap_tris = np.vectorize(orig_to_weld.get)(raw_cap_tris).astype(np.int64)
    # Remove any degenerate triangles created by welding
    t_ok = (cap_tris[:, 0] != cap_tris[:, 1]) & (cap_tris[:, 1] != cap_tris[:, 2]) & (cap_tris[:, 0] != cap_tris[:, 2])
    cap_tris = cap_tris[t_ok]

    # Keep only the largest connected component (excludes any stray ear tips)
    n_cv = len(cap_lp)
    edge_cnt = {}
    nbrs = [set() for _ in range(n_cv)]
    for t in cap_tris:
        a, b, c = int(t[0]), int(t[1]), int(t[2])
        for u, v in ((a, b), (b, c), (c, a)):
            ek = (u, v) if u < v else (v, u)
            edge_cnt[ek] = edge_cnt.get(ek, 0) + 1
            nbrs[u].add(v); nbrs[v].add(u)

    visited = set()
    best_comp = set()
    for start in range(n_cv):
        if start in visited or not nbrs[start]:
            continue
        comp, stack = set(), [start]
        while stack:
            u = stack.pop()
            if u in comp:
                continue
            comp.add(u)
            for nb in nbrs[u]:
                if nb not in comp:
                    stack.append(nb)
        visited |= comp
        if len(comp) > len(best_comp):
            best_comp = comp
    keep_tri = np.array([int(t[0]) in best_comp for t in cap_tris], dtype=bool)
    cap_tris = cap_tris[keep_tri]

    # Rebuild true welded hairline boundary (zero back-of-head seam!)
    edge_cnt = {}
    nbrs = [set() for _ in range(n_cv)]
    for t in cap_tris:
        a, b, c = int(t[0]), int(t[1]), int(t[2])
        for u, v in ((a, b), (b, c), (c, a)):
            ek = (u, v) if u < v else (v, u)
            edge_cnt[ek] = edge_cnt.get(ek, 0) + 1
            nbrs[u].add(v); nbrs[v].add(u)
    bverts = [v for v in best_comp if any(edge_cnt[(min(v, nb), max(v, nb))] == 1 for nb in nbrs[v])]
    bset = set(bverts)

    # BFS topological ring distance from hairline boundary (0..7 rings)
    ring_dist = np.full(n_cv, 7.0, dtype=np.float64)
    frontier = []
    for bv in bverts:
        ring_dist[bv] = 0.0
        frontier.append(bv)
    cur_d = 1.0
    while frontier and cur_d <= 7.0:
        nxt = []
        for u in frontier:
            for nb in nbrs[u]:
                if ring_dist[nb] > cur_d:
                    ring_dist[nb] = cur_d
                    nxt.append(nb)
        frontier = nxt
        cur_d += 1.0
    edge_t = np.clip(ring_dist / 6.0, 0.0, 1.0)
    edge_smooth = edge_t * edge_t * (3.0 - 2.0 * edge_t)

    # Smooth boundary contour nicely onto skull (4 passes)
    for _ in range(4):
        nxt_lp = cap_lp.copy()
        for bv in bverts:
            b_nbs = [nb for nb in nbrs[bv] if nb in bset]
            if len(b_nbs) >= 2:
                nxt_lp[bv] = 0.42 * cap_lp[bv] + 0.58 * cap_lp[b_nbs].mean(axis=0)
        cap_lp = nxt_lp

    # Gentle swept-back ceramic volume — NO harsh forehead V-notch, silky continuous crown!
    part_groove = (
        -0.00055
        * np.exp(-((cap_lp[:, 0]) / 0.014) ** 2)
        * smoothstep(-0.01, 0.05, cap_lp[:, 2])
        * smoothstep(0.03, 0.075, cap_lp[:, 1])
    )
    side_coord = np.abs(cap_lp[:, 0])
    sweep_phase = side_coord * 135.0 - cap_lp[:, 2] * 32.0 + cap_lp[:, 1] * 24.0
    broad_waves = (np.sin(sweep_phase) * 0.00072 + np.sin(sweep_phase * 2.0 + 0.5) * 0.00025) * smoothstep(0.2, 0.9, edge_t)
    crown_lift = 0.0052 * smoothstep(-0.03, 0.065, cap_lp[:, 1]) * (0.65 + 0.35 * smoothstep(0.04, -0.06, cap_lp[:, 2]))
    thick = 0.0010 + (0.0086 + crown_lift + broad_waves + part_groove) * edge_smooth
    cap_lp_disp = cap_lp + cap_ln * thick[:, None]

    # Compact to only used vertices in best_comp
    final_used = np.unique(cap_tris)
    fmap = {int(v): i for i, v in enumerate(final_used)}
    cap_lp_final = cap_lp_disp[final_used]
    cap_tris_final = np.vectorize(fmap.get)(cap_tris).astype(np.int64)

    cap_wp = head_origin[None, :] + cap_lp_final @ R_head.T
    cap_tris_final, cap_wn = compute_smooth_normals(cap_wp, cap_tris_final)

    # Graceful sculptural twisted chignon bun (pole along +Y vertical with smooth amplitude taper -> zero garlic dimple!)
    bun_center_local = np.array([0.0, 0.002, -0.114])
    bun_tilt = rot_axis_angle([1, 0, 0], -16.0)

    nu, nv = 56, 36
    u = np.linspace(0.0, 2.0 * math.pi, nu, endpoint=False)
    v = np.linspace(0.05, math.pi - 0.05, nv)
    uu, vv = np.meshgrid(u, v, indexing='ij')
    pole_fade = np.sin(vv) ** 1.4
    flute = 1.0 + pole_fade * (0.038 * np.sin(uu * 4.0 + vv * 3.8) + 0.016 * np.cos(uu * 7.0 - vv * 2.5))
    rx, ry, rz = 0.051, 0.042, 0.038
    # Orient parametric poles vertically (local Y) so the back center (-Z) is completely silky & dimple-free!
    bx = rx * np.sin(vv) * np.cos(uu) * flute
    by = ry * np.cos(vv) * (0.96 + 0.04 * np.sin(uu * 2.0) * pole_fade)
    bz = rz * np.sin(vv) * np.sin(uu) * flute

    bun_local_pts = np.column_stack([bx.ravel(), by.ravel(), bz.ravel()])
    north_pole = np.array([[0.0, ry * 0.96, 0.0]])
    south_pole = np.array([[0.0, -ry * 0.96, 0.0]])
    bun_local_pts = np.vstack([bun_local_pts, north_pole, south_pole])
    np_idx = nu * nv
    sp_idx = nu * nv + 1

    bun_tris = []
    for i in range(nu):
        inext = (i + 1) % nu
        for j in range(nv - 1):
            a = i * nv + j
            b = inext * nv + j
            c = inext * nv + j + 1
            d = i * nv + j + 1
            bun_tris.append([a, b, c])
            bun_tris.append([a, c, d])
        bun_tris.append([np_idx, i * nv, inext * nv])
        bun_tris.append([sp_idx, inext * nv + (nv - 1), i * nv + (nv - 1)])
    bun_tris = np.array(bun_tris, dtype=np.int64)
    bun_local_rot = bun_local_pts @ bun_tilt.T + bun_center_local[None, :]
    bun_wp = head_origin[None, :] + bun_local_rot @ R_head.T
    bun_center_world = head_origin + R_head @ bun_center_local
    bun_tris, bun_wn = compute_smooth_normals(bun_wp, bun_tris, ensure_outward_center=bun_center_world)

    # Merge cap + chignon bun into single BisqueHair mesh
    hair_p = np.vstack([cap_wp, bun_wp])
    hair_t = np.vstack([cap_tris_final, bun_tris + len(cap_wp)])
    hair_n = np.vstack([cap_wn, bun_wn])

    # Gleaming antique-gold hair ring collar seated cleanly around the gathered base of the chignon
    ring_center_local = bun_center_local + bun_tilt @ np.array([0.0, 0.0, 0.006])
    rmaj_x, rmaj_y, rmin = 0.0515, 0.043, 0.0046
    tu_n, tv_n = 48, 16
    tu = np.linspace(0.0, 2.0 * math.pi, tu_n, endpoint=False)
    tv = np.linspace(0.0, 2.0 * math.pi, tv_n, endpoint=False)
    tuu, tvv = np.meshgrid(tu, tv, indexing='ij')
    tx = (rmaj_x + rmin * np.cos(tvv)) * np.cos(tuu)
    ty = (rmaj_y + rmin * np.cos(tvv)) * np.sin(tuu)
    tz = rmin * np.sin(tvv)
    ring_local_pts = np.column_stack([tx.ravel(), ty.ravel(), tz.ravel()]) @ bun_tilt.T + ring_center_local[None, :]
    ring_wp = head_origin[None, :] + ring_local_pts @ R_head.T
    ring_tris = []
    for i in range(tu_n):
        inext = (i + 1) % tu_n
        for j in range(tv_n):
            jnext = (j + 1) % tv_n
            a = i * tv_n + j
            b = inext * tv_n + j
            c = inext * tv_n + jnext
            d = i * tv_n + jnext
            ring_tris.append([a, b, c])
            ring_tris.append([a, c, d])
    ring_tris = np.array(ring_tris, dtype=np.int64)
    ring_tris, ring_wn = compute_smooth_normals(ring_wp, ring_tris)

    back_min_y = float(hair_p[hair_p[:, 2] < 0.0, 1].min())
    print(f'   Porcelain BisqueHair: cap={len(cap_tris_final):,} tris + bun={len(bun_tris):,} tris | back_minY={back_min_y:.3f} (spine=1.448)')
    print(f'   GoldHairRing: {len(ring_tris):,} tris')
    return hair_p, hair_n, hair_t, ring_wp, ring_wn, ring_tris


def find_placement_anchors(body_p, body_n, bra_v, sh_v):
    """Find all 8 bare-skin placement anchors directly on the posed porcelain figure."""
    def pick(target, normal):
        t = np.array(target, dtype=np.float64)
        n = normalize_vecs(np.array(normal, dtype=np.float64))
        align = np.sum(body_n * n[None, :], axis=1)
        dists = np.linalg.norm(body_p - t[None, :], axis=1)
        score = np.where(align > 0.25, dists + (1.0 - align) * 0.045, 1e9)
        return int(np.argmin(score))

    # Spine (back between shoulder blades below sports-bra strap neck opening / clear of hair)
    spine_vi = pick([0.006, 1.448, -0.086], [0.09, 0.30, -0.95])

    # Left outer upper arm (x < -0.20, y ~ 1.28)
    mask_arm = (body_p[:, 0] < -0.165) & (np.abs(body_p[:, 1] - 1.279) < 0.025) & (body_p[:, 2] > -0.06) & (body_p[:, 2] < 0.04)
    arm_cands = np.nonzero(mask_arm)[0]
    upper_arm_vi = int(arm_cands[np.argmin(body_p[arm_cands, 0])])

    # Front-right oblique bare midriff/ribs strictly between BikerShorts maxY and SportsBra minY
    bra_min_y = float(bra_v[:, 1].min())
    shorts_max_y = float(sh_v[:, 1].max())
    ribs_target_y = min(bra_min_y - 0.032, max(shorts_max_y + 0.035, 1.145))
    mask_ribs = (
        (body_p[:, 0] > 0.075)
        & (body_p[:, 0] < 0.132)
        & (np.abs(body_p[:, 1] - ribs_target_y) < 0.018)
        & (body_p[:, 2] > 0.055)
    )
    ribs_cands = np.nonzero(mask_ribs)[0]
    ribs_dot = body_n[ribs_cands, 0] * 0.58 + body_n[ribs_cands, 2] * 0.81
    ribs_vi = int(ribs_cands[np.argmax(ribs_dot)])

    forearm_bot_vi = pick([-0.199, 1.019, 0.031], [0.12, 0.18, 0.98])
    forearm_keep_vi = pick([0.197, 1.013, 0.031], [-0.12, 0.18, 0.98])
    wrist_vi = pick([-0.221, 0.920, 0.053], [-0.21, 0.23, 0.95])
    thigh_vi = pick([0.179, 0.633, 0.018], [0.98, -0.08, 0.19])
    lower_leg_vi = pick([-0.168, 0.332, -0.062], [-0.75, -0.09, -0.66])

    print(f'   Anchor checks: bra_minY={bra_min_y:.4f}, shorts_maxY={shorts_max_y:.4f}, ribs_Y={body_p[ribs_vi,1]:.4f}, ribs_Z={body_p[ribs_vi,2]:.4f}, upper_arm_X={body_p[upper_arm_vi,0]:.4f}')
    return {
        'spine': (spine_vi, round(math.pi, 4), 1.44, 1.25),
        'upper-arm': (upper_arm_vi, 1.52, 1.30, 1.32),
        'ribs': (ribs_vi, -0.62, 1.16, 1.32),
        'forearm-botanical': (forearm_bot_vi, 0.45, 1.10, 1.32),
        'forearm-keepsake': (forearm_keep_vi, -0.45, 1.10, 1.32),
        'wrist': (wrist_vi, 0.48, 1.02, 1.22),
        'thigh': (thigh_vi, -1.05, 0.65, 1.38),
        'lower-leg': (lower_leg_vi, 2.45, 0.35, 1.38),
    }


# ============================================================
# 6. GLB 2.0 EXPORTER & 6-PANEL VISUAL CHECK
# ============================================================

def write_glb(out_path, meshes):
    bin_chunks = bytearray()
    buffer_views, accessors, gltf_meshes, nodes = [], [], [], []

    def add_view(data_bytes, target):
        while len(bin_chunks) % 4 != 0:
            bin_chunks.append(0)
        off = len(bin_chunks)
        bin_chunks.extend(data_bytes)
        idx = len(buffer_views)
        buffer_views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data_bytes), 'target': target})
        return idx

    for m in meshes:
        pos = np.ascontiguousarray(m['positions'], dtype='<f4')
        norm = np.ascontiguousarray(m['normals'], dtype='<f4')
        idx = m['indices']
        use_u16 = len(pos) < 65535
        idx_arr = np.ascontiguousarray(idx, dtype='<u2' if use_u16 else '<u4')
        idx_comp = 5123 if use_u16 else 5125

        bv_pos = add_view(pos.tobytes(), 34962)
        acc_pos = len(accessors)
        accessors.append({
            'bufferView': bv_pos, 'componentType': 5126, 'count': int(len(pos)), 'type': 'VEC3',
            'min': [float(x) for x in pos.min(axis=0)], 'max': [float(x) for x in pos.max(axis=0)],
        })
        bv_norm = add_view(norm.tobytes(), 34962)
        acc_norm = len(accessors)
        accessors.append({'bufferView': bv_norm, 'componentType': 5126, 'count': int(len(norm)), 'type': 'VEC3'})
        attrs = {'POSITION': acc_pos, 'NORMAL': acc_norm}

        if m.get('uvs') is not None:
            uv_g = np.ascontiguousarray(np.column_stack([m['uvs'][:, 0], 1.0 - m['uvs'][:, 1]]), dtype='<f4')
            bv_uv = add_view(uv_g.tobytes(), 34962)
            acc_uv = len(accessors)
            accessors.append({'bufferView': bv_uv, 'componentType': 5126, 'count': int(len(uv_g)), 'type': 'VEC2'})
            attrs['TEXCOORD_0'] = acc_uv

        if m.get('colors_lin') is not None:
            col = np.ascontiguousarray(np.clip(m['colors_lin'], 0.0, 1.0), dtype='<f4')
            bv_col = add_view(col.tobytes(), 34962)
            acc_col = len(accessors)
            accessors.append({'bufferView': bv_col, 'componentType': 5126, 'count': int(len(col)), 'type': 'VEC3'})
            attrs['COLOR_0'] = acc_col

        bv_idx = add_view(idx_arr.ravel().tobytes(), 34963)
        acc_idx = len(accessors)
        accessors.append({'bufferView': bv_idx, 'componentType': idx_comp, 'count': int(idx_arr.size), 'type': 'SCALAR'})

        gltf_meshes.append({'name': m['name'], 'primitives': [{'attributes': attrs, 'indices': acc_idx, 'mode': 4}]})
        nodes.append({'name': m['name'], 'mesh': len(gltf_meshes) - 1})

    gltf = {
        'asset': {'version': '2.0', 'generator': 'Tattoos by Helen CC0 Studio PBR Figure Builder v5'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': gltf_meshes,
        'buffers': [{'byteLength': len(bin_chunks)}],
        'bufferViews': buffer_views, 'accessors': accessors,
    }
    raw_json = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    if len(raw_json) % 4:
        raw_json += b' ' * (4 - (len(raw_json) % 4))
    bin_bytes = bytes(bin_chunks)
    if len(bin_bytes) % 4:
        bin_bytes += b'\x00' * (4 - (len(bin_bytes) % 4))
    total_len = 12 + 8 + len(raw_json) + 8 + len(bin_bytes)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total_len))
        f.write(struct.pack('<II', len(raw_json), 0x4E4F534A))
        f.write(raw_json)
        f.write(struct.pack('<II', len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)
    print(f'Wrote {out_path} ({total_len / (1024 * 1024):.2f} MB, {len(meshes)} meshes)')


def render_6panel(scene_meshes, out_path):
    t0 = time.time()
    pw, ph = 460, 680
    canvas = Image.new('RGB', (pw * 3, ph * 2), (222, 217, 211))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 16)
    except Exception:
        font = ImageFont.load_default()

    panels = [
        ('FRONT FULL (PORCELAIN)', dict(yaw=0.0, y0=0.0, y1=1.78, xc=0.0, bg=(218, 214, 210))),
        ('BACK FULL (CHIGNON + GOLD)', dict(yaw=180.0, y0=0.0, y1=1.78, xc=0.0, bg=(218, 214, 210))),
        ('3/4 RIGHT (ARMS & RIBS)', dict(yaw=36.0, y0=0.0, y1=1.78, xc=0.0, bg=(218, 214, 210))),
        ('MACRO FACE (CLOSED EYES)', dict(yaw=4.0, y0=1.47, y1=1.77, xc=0.008, bg=(206, 201, 196))),
        ('BACK CHIGNON & SPINE', dict(yaw=180.0, y0=1.22, y1=1.77, xc=0.0, bg=(206, 201, 196))),
        ('PROFILE (HAIRLINE & EAR)', dict(yaw=-90.0, y0=1.47, y1=1.77, xc=0.0, bg=(206, 201, 196))),
    ]

    key = np.array([0.48, 0.42, 0.77]); key /= np.linalg.norm(key)
    fill = np.array([-0.68, 0.25, 0.69]); fill /= np.linalg.norm(fill)

    for pi, (label, kw) in enumerate(panels):
        yaw = math.radians(-kw['yaw'])
        cy, sy = math.cos(yaw), math.sin(yaw)
        span_y = (kw['y1'] - kw['y0']) * 1.06
        scale = (ph - 44) / span_y
        ym = 0.5 * (kw['y0'] + kw['y1'])
        zbuf = np.full((ph, pw), -1e9, dtype=np.float32)
        img = np.full((ph, pw, 3), kw['bg'], dtype=np.uint8)

        for sm in scene_meshes:
            v, n, idx = sm['positions'], sm['normals'], sm['indices']
            px = v[:, 0] * cy + v[:, 2] * sy
            py = v[:, 1]
            pz = -v[:, 0] * sy + v[:, 2] * cy
            nx = n[:, 0] * cy + n[:, 2] * sy
            ny = n[:, 1]
            nz = -n[:, 0] * sy + n[:, 2] * cy
            sx = (px - kw['xc']) * scale + pw * 0.5
            sy_p = ph * 0.5 + 12.0 - (py - ym) * scale

            double_sided = sm.get('double_sided', False)
            nd = np.maximum(0.0, np.abs(nx * key[0] + ny * key[1] + nz * key[2]) if double_sided else nx * key[0] + ny * key[1] + nz * key[2])
            nf = np.maximum(0.0, np.abs(nx * fill[0] + ny * fill[1] + nz * fill[2]) if double_sided else nx * fill[0] + ny * fill[1] + nz * fill[2])
            lit = 0.42 + 0.54 * nd + 0.24 * nf
            vc, tex, uvs = sm['preview_srgb'], sm.get('tex'), sm.get('uvs')
            alpha_cut, wrap = sm.get('alpha_cut', 0.0), sm.get('wrap', False)

            i0, i1, i2 = idx[:, 0], idx[:, 1], idx[:, 2]
            ax, ay, az = sx[i0], sy_p[i0], pz[i0]
            bx, by, bz = sx[i1], sy_p[i1], pz[i1]
            cx, cy_p, cz = sx[i2], sy_p[i2], pz[i2]
            area2 = (bx - ax) * (cy_p - ay) - (by - ay) * (cx - ax)
            vis = (np.abs(area2) > 1e-4) if double_sided else (area2 < -1e-4)
            vis &= (
                (np.maximum(np.maximum(ax, bx), cx) >= 0) & (np.minimum(np.minimum(ax, bx), cx) < pw)
                & (np.maximum(np.maximum(ay, by), cy_p) >= 0) & (np.minimum(np.minimum(ay, by), cy_p) < ph)
            )
            for g in np.nonzero(vis)[0]:
                x0, y0, z0 = ax[g], ay[g], az[g]
                x1, y1, z1 = bx[g], by[g], bz[g]
                x2, y2, z2 = cx[g], cy_p[g], cz[g]
                ix0, ix1 = max(0, int(math.floor(min(x0, x1, x2)))), min(pw - 1, int(math.ceil(max(x0, x1, x2))))
                iy0, iy1 = max(0, int(math.floor(min(y0, y1, y2)))), min(ph - 1, int(math.ceil(max(y0, y1, y2))))
                if ix1 < ix0 or iy1 < iy0:
                    continue
                gx, gy = np.meshgrid(np.arange(ix0, ix1 + 1, dtype=np.float64), np.arange(iy0, iy1 + 1, dtype=np.float64))
                d = area2[g]
                w0 = ((x1 - gx) * (y2 - gy) - (y1 - gy) * (x2 - gx)) / d
                w1 = ((x2 - gx) * (y0 - gy) - (y2 - gy) * (x0 - gx)) / d
                w2 = 1.0 - w0 - w1
                m = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
                if not np.any(m):
                    continue
                qx, qy = gx[m].astype(np.int32), gy[m].astype(np.int32)
                qz = (w0[m] * z0 + w1[m] * z1 + w2[m] * z2).astype(np.float32)
                fr = qz > zbuf[qy, qx]
                if not np.any(fr):
                    continue
                qx, qy, qz_f = qx[fr], qy[fr], qz[fr]
                b0, b1, b2 = w0[m][fr], w1[m][fr], w2[m][fr]
                shade = b0 * lit[i0[g]] + b1 * lit[i1[g]] + b2 * lit[i2[g]]
                vcol = b0[:, None] * vc[i0[g]] + b1[:, None] * vc[i1[g]] + b2[:, None] * vc[i2[g]]
                if tex is not None and uvs is not None:
                    th, tw = tex.shape[0], tex.shape[1]
                    tu = b0 * uvs[i0[g], 0] + b1 * uvs[i1[g], 0] + b2 * uvs[i2[g], 0]
                    tv = b0 * uvs[i0[g], 1] + b1 * uvs[i1[g], 1] + b2 * uvs[i2[g], 1]
                    if wrap:
                        tx = np.floor(tu * tw).astype(np.int32) % tw
                        ty = np.floor((1.0 - tv) * th).astype(np.int32) % th
                    else:
                        tx = np.clip(np.rint(tu * (tw - 1)).astype(np.int32), 0, tw - 1)
                        ty = np.clip(np.rint((1.0 - tv) * (th - 1)).astype(np.int32), 0, th - 1)
                    samp = tex[ty, tx]
                    if samp.shape[1] == 4:
                        al = samp[:, 3]
                        keep = al >= alpha_cut
                        if not np.any(keep):
                            continue
                        qx, qy, qz_f, shade, vcol = qx[keep], qy[keep], qz_f[keep], shade[keep], vcol[keep]
                        if alpha_cut <= 0.15:
                            a_k = al[keep, None]
                            dst = img[qy, qx].astype(np.float64) / 255.0
                            src = np.clip(vcol * samp[keep, :3] * shade[:, None], 0.0, 1.0)
                            img[qy, qx] = np.clip((dst * (1.0 - a_k) + src * a_k) * 255.0 + 0.5, 0, 255).astype(np.uint8)
                            continue
                        vcol = vcol * samp[keep, :3]
                    else:
                        vcol = vcol * samp
                zbuf[qy, qx] = qz_f
                img[qy, qx] = np.clip(vcol * shade[:, None] * 255.0 + 0.5, 0, 255).astype(np.uint8)

        ox, oy = (pi % 3) * pw, (pi // 3) * ph
        canvas.paste(Image.fromarray(img), (ox, oy))
        bbox = draw.textbbox((ox + 12, oy + 10), label, font=font)
        draw.rectangle([bbox[0] - 6, bbox[1] - 4, bbox[2] + 6, bbox[3] + 4], fill=(38, 33, 29))
        draw.text((ox + 12, oy + 10), label, fill=(248, 242, 234), font=font)

    canvas.save(out_path)
    print(f'Saved 6-panel preview to {out_path} in {time.time() - t0:.2f}s')


# ============================================================
# MAIN
# ============================================================

def main():
    warnings.filterwarnings('ignore', category=RuntimeWarning)
    t0 = time.time()

    print('1. Loading MakeHuman CC0 base.obj + female morphs + warm FACS smile targets...')
    raw_verts, raw_uvs, groups = parse_base_obj(os.path.join(MH_DIR, 'base.obj'))
    morphed = apply_targets(raw_verts)

    print('2. Posing skeleton via exact anatomical hinge-axis elbows & forearm pronation...')
    posed, rest_n, head_mat, skin_mats, norm_info = pose_skeleton_lbs(morphed, groups)

    print('3. Running UV-seam-safe Catmull-Clark subdivision on BodySkin...')
    bp, br, buv, bfq_p, bfq_uv = extract_submesh_quads(posed, rest_n, raw_uvs, groups['body'])
    bp, br, buv, bfq_p, bfq_uv = catmull_clark_subdivide(bp, br, buv, bfq_p, bfq_uv, use_uv=True)
    body_p, body_r, body_uv, body_tris = quads_to_uv_split_mesh(bp, br, buv, bfq_p, bfq_uv)
    body_center = np.array([0.0, 0.9, 0.0])
    body_tris, body_norms = compute_smooth_normals(body_p, body_tris, ensure_outward_center=body_center)
    _, body_rest_norms = compute_smooth_normals(body_r, body_tris, ensure_outward_center=body_center)
    body_tree = cKDTree(body_p)
    print(f'   BodySkin: {len(body_p):,} verts, {len(body_tris):,} tris')

    print('4. Fitting PorcelainEyes & sculpting solid ceramic BisqueHair chignon + GoldHairRing...')
    ep_r, _, e_uvs, e_faces = fit_mhclo_raw(
        os.path.join(REAL_DIR, 'eyes/high-poly.mhclo'),
        os.path.join(REAL_DIR, 'eyes/high-poly.obj'),
        morphed, skin_mats, norm_info, head_mat=head_mat, force_head_rigid=True,
    )
    eye_p, eye_n, _, eye_t = faces_to_uv_split_tris(ep_r, e_uvs, e_faces)

    hair_p, hair_n, hair_t, ring_p, ring_n, ring_t = build_sculpted_porcelain_hair(
        body_p, body_norms, body_tris, eye_p, head_mat
    )

    print('5. Fitting BisqueBra & BisqueShorts (pure-quad Catmull-Clark)...')
    bra_p_r, bra_fit, bra_uvs, bra_faces = fit_mhclo_raw(
        os.path.join(REAL_DIR, 'punkduck_sport_bra/punkduck_sport_bra.mhclo'),
        os.path.join(REAL_DIR, 'punkduck_sport_bra/sport_bra01.obj'),
        morphed, skin_mats, norm_info,
    )
    bp_q, br_q, buv_q, bfq_p, bfq_uv = extract_submesh_quads(bra_p_r, bra_fit, bra_uvs, bra_faces)
    bp_q, br_q, buv_q, bfq_p, bfq_uv = catmull_clark_subdivide(bp_q, br_q, buv_q, bfq_p, bfq_uv, use_uv=True)
    bra_v, _, _, bra_t = quads_to_uv_split_mesh(bp_q, br_q, buv_q, bfq_p, bfq_uv)
    bra_t, bra_n = compute_smooth_normals(bra_v, bra_t)
    bra_v, bra_n, bra_t = add_garment_clearance_and_rim(bra_v, bra_n, bra_t, body_tree, body_p, body_norms, min_gap=0.0045)
    # Tighten top shoulder-strap edge lips smoothly down so no corner peeks
    _bd, _bni = body_tree.query(bra_v, k=1, workers=-1)
    _bsig = np.sum((bra_v - body_p[_bni]) * body_norms[_bni], axis=1)
    _clamp_bra = (bra_v[:, 1] > 1.435) & (_bsig > 0.0052) & (_bd < 0.025)
    bra_v[_clamp_bra] = body_p[_bni[_clamp_bra]] + body_norms[_bni[_clamp_bra]] * 0.0049
    bra_t, bra_n = compute_smooth_normals(bra_v, bra_t)

    ss_p_r, ss_fit, ss_uvs, ss_faces = fit_mhclo_raw(
        os.path.join(REAL_DIR, 'clothes/female_sportsuit01/female_sportsuit01.mhclo'),
        os.path.join(REAL_DIR, 'clothes/female_sportsuit01/female_sportsuit01.obj'),
        morphed, skin_mats, norm_info,
    )
    cx_n, ymin_n, cz_n, sc_n = norm_info
    ss_rest_y = (ss_fit[:, 1] - ymin_n) * sc_n + REST_Y
    shorts_faces = [
        f for f in ss_faces
        if len(f) == 4 and max(ss_rest_y[vi] for vi, _ in f) < 1.12 and float(np.mean([ss_rest_y[vi] for vi, _ in f])) >= 0.768
    ]
    sp_q, sr_q, suv_q, sfq_p, sfq_uv = extract_submesh_quads(ss_p_r, ss_fit, ss_uvs, shorts_faces)
    sp_q, sr_q, suv_q, sfq_p, sfq_uv = catmull_clark_subdivide(sp_q, sr_q, suv_q, sfq_p, sfq_uv, use_uv=True)
    sh_v, _, _, sh_t = quads_to_uv_split_mesh(sp_q, sr_q, suv_q, sfq_p, sfq_uv)
    sh_t, sh_n = compute_smooth_normals(sh_v, sh_t)
    sh_v, sh_n, sh_t = add_garment_clearance_and_rim(sh_v, sh_n, sh_t, body_tree, body_p, body_norms, min_gap=0.0032)
    _sd, _sni = body_tree.query(sh_v, k=1, workers=-1)
    _ssig = np.sum((sh_v - body_p[_sni]) * body_norms[_sni], axis=1)
    _clamp_sh = (sh_v[:, 1] > 0.99) & (_ssig > 0.0038) & (_sd < 0.02)
    sh_v[_clamp_sh] = body_p[_sni[_clamp_sh]] + body_norms[_sni[_clamp_sh]] * 0.0030
    sh_t, sh_n = compute_smooth_normals(sh_v, sh_t)
    print(f'   BisqueBra={len(bra_t):,} tris | BisqueShorts={len(sh_t):,} tris | shorts minY={sh_v[:,1].min():.3f}')

    print('6. Baking deepened museum-grade porcelain sculptural AO (no external textures needed)...')
    skin_ao_srgb, skin_ao_lin = bake_soft_ao(
        body_p, body_norms, body_tris,
        dark_srgb=np.array([196.0, 182.0, 170.0]),
        mid_srgb=np.array([238.0, 230.0, 222.0]),
        hi_srgb=np.array([255.0, 253.0, 250.0]),
        strength=0.68,
    )
    eye_srgb_vec = np.array([234.0, 226.0, 218.0]) / 255.0
    eye_ao_srgb = np.tile(eye_srgb_vec[None, :], (len(eye_p), 1))
    eye_ao_lin = np.power(eye_ao_srgb, 2.2)

    hair_ao_srgb, hair_ao_lin = bake_soft_ao(
        hair_p, hair_n, hair_t,
        dark_srgb=np.array([176.0, 162.0, 148.0]),
        mid_srgb=np.array([230.0, 220.0, 210.0]),
        hi_srgb=np.array([252.0, 248.0, 242.0]),
        strength=0.85,
    )
    bra_ao_srgb, bra_ao_lin = bake_soft_ao(
        bra_v, bra_n, bra_t,
        dark_srgb=np.array([152.0, 140.0, 132.0]),
        mid_srgb=np.array([214.0, 204.0, 196.0]),
        hi_srgb=np.array([248.0, 244.0, 240.0]),
        strength=0.78,
    )
    sh_ao_srgb, sh_ao_lin = bake_soft_ao(
        sh_v, sh_n, sh_t,
        dark_srgb=np.array([152.0, 140.0, 132.0]),
        mid_srgb=np.array([214.0, 204.0, 196.0]),
        hi_srgb=np.array([248.0, 244.0, 240.0]),
        strength=0.78,
    )

    print('7. Exporting porcelain studio-figure.glb (6 meshes, zero external texture files) & 8 bare-skin anchors...')
    write_glb(GLB_OUT, [
        {'name': 'PorcelainBody', 'positions': body_p, 'normals': body_norms, 'uvs': None, 'colors_lin': skin_ao_lin, 'indices': body_tris},
        {'name': 'PorcelainEyes', 'positions': eye_p, 'normals': eye_n, 'uvs': None, 'colors_lin': eye_ao_lin, 'indices': eye_t},
        {'name': 'BisqueHair', 'positions': hair_p, 'normals': hair_n, 'uvs': None, 'colors_lin': hair_ao_lin, 'indices': hair_t},
        {'name': 'GoldHairRing', 'positions': ring_p, 'normals': ring_n, 'uvs': None, 'colors_lin': None, 'indices': ring_t},
        {'name': 'BisqueBra', 'positions': bra_v, 'normals': bra_n, 'uvs': None, 'colors_lin': bra_ao_lin, 'indices': bra_t},
        {'name': 'BisqueShorts', 'positions': sh_v, 'normals': sh_n, 'uvs': None, 'colors_lin': sh_ao_lin, 'indices': sh_t},
    ])

    anchor_vids = find_placement_anchors(body_p, body_norms, bra_v, sh_v)
    anchors = {}
    for aid, (vi, yaw, ch, cd) in anchor_vids.items():
        pos, nrm = body_p[vi], body_norms[vi]
        anchors[aid] = {
            'position': [round(float(pos[0]), 5), round(float(pos[1]), 5), round(float(pos[2]), 5)],
            'normal': [round(float(nrm[0]), 5), round(float(nrm[1]), 5), round(float(nrm[2]), 5)],
            'preferredYaw': yaw,
            'cameraHeight': ch,
            'cameraDistance': cd,
        }

    ribbon_pts = []
    steps = 48
    for i in range(steps):
        t = i / (steps - 1)
        y = 1.50 - t * 1.24
        angle = math.pi * 0.92 + t * math.pi * 2.15
        band = np.abs(body_p[:, 1] - y) < 0.095
        max_r = float(np.max(np.hypot(body_p[band, 0], body_p[band, 2]))) if np.any(band) else 0.25
        r = max(max_r + 0.095, 0.34)
        ribbon_pts.append([round(math.sin(angle) * r, 4), round(y, 4), round(math.cos(angle) * r, 4)])

    meta = {
        'model': 'Tattoos by Helen Glazed Bone-China & Matte Bisque Porcelain Sculpture v8',
        'pipeline': 'CC0-MakeHuman-LBS-FACS-ClosedEyelids-SculptedChignon-AO-GLB',
        'height': round(float(body_p[:, 1].max() - body_p[:, 1].min()), 4),
        'vertexCount': int(len(body_p) + len(eye_p) + len(hair_p) + len(ring_p) + len(bra_v) + len(sh_v)),
        'triangleCount': int(len(body_tris) + len(eye_t) + len(hair_t) + len(ring_t) + len(bra_t) + len(sh_t)),
        'anchors': anchors,
        'ribbonPoints': ribbon_pts,
    }
    with open(META_OUT, 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=2)

    print('8. Rendering 6-panel porcelain visual check...')
    body_tint = np.array([243.0, 236.0, 226.0]) / 255.0
    hair_tint = np.array([230.0, 219.0, 206.0]) / 255.0
    gold_tint = np.array([198.0, 164.0, 118.0]) / 255.0
    wear_tint = np.array([199.0, 187.0, 176.0]) / 255.0
    render_6panel([
        {'positions': body_p, 'normals': body_norms, 'indices': body_tris, 'preview_srgb': skin_ao_srgb * body_tint[None, :]},
        {'positions': eye_p, 'normals': eye_n, 'indices': eye_t, 'preview_srgb': eye_ao_srgb * body_tint[None, :]},
        {'positions': hair_p, 'normals': hair_n, 'indices': hair_t, 'preview_srgb': hair_ao_srgb * hair_tint[None, :]},
        {'positions': ring_p, 'normals': ring_n, 'indices': ring_t, 'preview_srgb': np.tile(gold_tint[None, :], (len(ring_p), 1))},
        {'positions': bra_v, 'normals': bra_n, 'indices': bra_t, 'double_sided': True, 'preview_srgb': bra_ao_srgb * wear_tint[None, :]},
        {'positions': sh_v, 'normals': sh_n, 'indices': sh_t, 'double_sided': True, 'preview_srgb': sh_ao_srgb * wear_tint[None, :]},
    ], PREVIEW_OUT)

    print(f'Done in {time.time() - t0:.2f}s')


if __name__ == '__main__':
    main()
