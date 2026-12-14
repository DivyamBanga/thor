"""Skeleton layout (must match src/player/thor.js) and procedural skin weights."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'lib'))
import numpy as np
from geo import smooth

JOINTS = {
    'pelvis': (0, 0.97, 0), 'spine': (0, 1.08, 0), 'chest': (0, 1.25, 0), 'neck': (0, 1.57, 0), 'head': (0, 1.70, 0),
    'hairA': (0, 1.795, 0.115), 'hairB': (0, 1.585, 0.27),
    'upperArmL': (-0.37, 1.50, 0), 'forearmL': (-0.37, 1.16, 0), 'upperArmR': (0.37, 1.50, 0), 'forearmR': (0.37, 1.16, 0),
    'thighL': (-0.14, 0.95, 0), 'shinL': (-0.135, 0.48, 0), 'footL': (-0.13, 0.09, 0),
    'thighR': (0.14, 0.95, 0), 'shinR': (0.135, 0.48, 0), 'footR': (0.13, 0.09, 0),
}
PARENTS = {
    'pelvis': None, 'spine': 'pelvis', 'chest': 'spine', 'neck': 'chest', 'head': 'neck', 'hairA': 'head', 'hairB': 'hairA',
    'upperArmL': 'chest', 'forearmL': 'upperArmL', 'upperArmR': 'chest', 'forearmR': 'upperArmR',
    'thighL': 'pelvis', 'shinL': 'thighL', 'footL': 'shinL', 'thighR': 'pelvis', 'shinR': 'thighR', 'footR': 'shinR',
}
NAMES = list(JOINTS.keys())
IDX = {n: i for i, n in enumerate(NAMES)}

def low(c, hw, y):
    """weight of the LOWER bone across a joint at height c (1 below c-hw, 0 above c+hw)"""
    return 1 - smooth(c - hw, c + hw, y)

def part_weights(part, P):
    n = len(P); W = np.zeros((n, len(NAMES)), np.float32)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    def add(bone, w): W[:, IDX[bone]] += w
    side = np.where(x < 0, 'L', 'R')
    if part in ('head', 'fist', 'gauntlet') and part == 'head': add('head', 1)
    elif part == 'hairA': add('hairA', 1)
    elif part == 'hairB': add('hairB', 1)
    elif part == 'neck':
        wc = 1 - smooth(1.50, 1.58, y); wh = smooth(1.64, 1.72, y)
        add('chest', wc); add('head', wh); add('neck', 1 - wc - wh)
    elif part in ('torso', 'belt', 'byrnie'):
        wp = 1 - smooth(0.96, 1.10, y); wc = smooth(1.14, 1.28, y); ws = 1 - wp - wc
        # skirt below the belt: legs pull the hem
        wt = smooth(1.0, 0.72, y) * 0.95 * smooth(0.0, 0.10, np.abs(x)) if part == 'torso' else np.zeros(n)
        for sgn, nm in ((-1, 'thighL'), (1, 'thighR')):
            m = (np.sign(x) == sgn)
            add(nm, np.where(m, wt * wp, 0))
        add('pelvis', wp * (1 - wt)); add('spine', ws); add('chest', wc)
        # neck end of the tunic follows the neck a bit
        if part == 'torso':
            wn = smooth(1.58, 1.64, y) * 0.5
            W *= (1 - wn)[:, None]; add('neck', wn)
    elif part in ('legL', 'legR'):
        s = part[-1]
        W1 = low(0.93, 0.09, y); W2 = low(0.48, 0.07, y); W3 = low(0.10, 0.05, y)
        add('pelvis', 1 - W1); add('thigh' + s, W1 * (1 - W2)); add('shin' + s, W1 * W2 * (1 - W3)); add('foot' + s, W1 * W2 * W3)
    elif part in ('bootL', 'bootR'): add('foot' + part[-1], 1)
    elif part == 'sleeve':
        s = np.where(x < 0, 0, 1)
        wc = 0.7 * smooth(1.47, 1.578, y); lf = low(1.16, 0.075, y)
        for sg, sn in ((0, 'L'), (1, 'R')):
            m = (s == sg)
            add('chest', np.where(m, wc, 0)); add('upperArm' + sn, np.where(m, (1 - wc) * (1 - lf), 0)); add('forearm' + sn, np.where(m, (1 - wc) * lf, 0))
    elif part in ('gauntlet', 'fist'):
        for sg, sn in ((-1, 'L'), (1, 'R')): add('forearm' + sn, np.where(np.sign(x) == sg, 1, 0))
    elif part == 'mantle':
        wa = 0.3 * smooth(0.34, 0.5, np.abs(x)) * smooth(1.5, 1.4, y) * 0 + 0.28 * smooth(0.36, 0.52, np.abs(x)) * (1 - smooth(1.50, 1.64, y))
        wn = 0.5 * smooth(1.60, 1.70, y)
        for sg, sn in ((-1, 'L'), (1, 'R')): add('upperArm' + sn, np.where(np.sign(x) == sg, wa, 0))
        add('neck', wn * (1 - wa)); add('chest', (1 - wa) * (1 - wn))
    else:
        raise KeyError(part)
    return W

def all_weights(geo):
    W = np.zeros((len(geo.V), len(NAMES)), np.float32)
    for k, c in enumerate(geo.chunks):
        sel = geo.chunk_of == k
        pw = c.part
        part = 'sleeve' if pw == 'sleeve' else pw
        if pw.startswith('head'): part = 'head'
        W[sel] = part_weights(part, geo.V[sel])
    s = W.sum(1, keepdims=True); W /= np.maximum(s, 1e-6)
    return W
