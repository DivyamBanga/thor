import numpy as np
from thor_geo import R
from atlas import hexc
C = {R['SKIN']: '#c58c6c', R['HAIR']: '#94501f', R['BEARD']: '#8a4519', R['WOOL']: '#173068', R['SCALE']: '#3a4766', R['IRON']: '#6b7a99', R['GOLD']: '#d6a940',
     R['LEATHER']: '#4a2d1a', R['FUR']: '#6d717b', R['TROUSER']: '#38354a', R['WRAP']: '#6a573a', R['BOOT']: '#3a2315', R['BRAID']: '#c7843a'}
def evaluate(r, c):
    n = len(c['pa'])
    return dict(color=np.tile(hexc(C[r]), (n, 1)) * (0.85 + 0.15 * np.sin(c['vm'] * 300)[:, None]), rough=np.full(n, 0.6), metal=np.full(n, 0.0), height=np.zeros(n))
