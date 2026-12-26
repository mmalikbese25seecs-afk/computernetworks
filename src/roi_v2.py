"""
roi_v2.py - Stage 3: ROI streaming that RESPECTS the byte budget.
Changes from roi_streaming.py (Stage 2):
  1. Only the ROI tiles are sent in the second layer (packed side by side), not a mostly-black full frame.
  2. Cheaper ladder rungs: downscaled background, smaller margin.
  3. If nothing fits, fall back to a tiny whole frame instead of breaking the budget.
  4. The tile map (1 bit per tile) is counted in the bytes.
"""
import cv2
import numpy as np
import metrics
import streaming

TILE, MARGIN = 64, 48
# (margin factor, background scale, background quality, ROI quality), best first
LADDER = [(1, 1, 50, 90), (1, 1, 40, 90), (1, 1, 30, 90), (1, 1, 20, 85), (1, 1, 15, 85),
          (1, 1, 10, 80), (1, 1, 5, 75), (1, .5, 30, 75), (.5, .5, 20, 70), (.5, .5, 10, 60),
          (0, .25, 20, 50), (0, .25, 10, 40)]
WHOLE = [(1, q) for q in (90, 80, 70, 60, 50, 40, 30, 20, 10)] + [(.5, 30), (.5, 10), (.25, 10), (.125, 5)]


def scaled_jpeg(img, scale, q):
    """JPEG at a reduced resolution; the receiver scales it back up. Returns (bytes, image)."""
    if scale == 1:
        return streaming.jpeg_encode(img, q)
    H, W = img.shape[:2]
    small = cv2.resize(img, (int(W * scale), int(H * scale)), interpolation=cv2.INTER_AREA)
    n, dec = streaming.jpeg_encode(small, q)
    return n, cv2.resize(dec, (W, H), interpolation=cv2.INTER_LINEAR)


def tile_list(shape, boxes, tile, margin):
    """Which tiles (row, col) touch a possible victim (box + margin)."""
    H, W = shape[:2]
    tiles = set()
    for b in boxes:
        x1, y1 = max(int(b[0] - margin), 0), max(int(b[1] - margin), 0)
        x2, y2 = min(int(b[2] + margin), W - 1), min(int(b[3] + margin), H - 1)
        tiles |= {(r, c) for r in range(y1 // tile, y2 // tile + 1) for c in range(x1 // tile, x2 // tile + 1)}
    return sorted(tiles)


def encode_tiles(img, tiles, tile, q):
    """Pack the ROI tiles into one small image and JPEG it. Returns (bytes, decoded tiles)."""
    H, W = img.shape[:2]
    # Repeat edge pixels to finish the last tile. Crop them off when pasting.
    pad = cv2.copyMakeBorder(img, 0, (-H) % tile, 0, (-W) % tile, cv2.BORDER_REPLICATE)
    cols = int(np.ceil(np.sqrt(len(tiles))))
    rows = int(np.ceil(len(tiles) / cols))
    mosaic = np.zeros((rows * tile, cols * tile, 3), np.uint8)
    for k, (r, c) in enumerate(tiles):
        y, x = divmod(k, cols)
        mosaic[y * tile:(y + 1) * tile, x * tile:(x + 1) * tile] = pad[r * tile:(r + 1) * tile, c * tile:(c + 1) * tile]
    n, dec = streaming.jpeg_encode(mosaic, q)
    out = []
    for k in range(len(tiles)):
        y, x = divmod(k, cols)
        out.append(dec[y * tile:(y + 1) * tile, x * tile:(x + 1) * tile])
    return n, out


def paste_tiles(bg, tiles, data, tile, keep=None):
    """Put the received ROI tiles on top of the background."""
    out = bg.copy()
    H, W = out.shape[:2]
    for k, (r, c) in enumerate(tiles):
        if keep is not None and not keep[k]:
            continue
        y, x = r * tile, c * tile
        h, w = min(tile, H - y), min(tile, W - x)
        out[y:y + h, x:x + w] = data[k][:h, :w]
    return out


def whole_frame(img, budget):
    """Best whole-frame encoding that fits (ABR that may also downscale)."""
    for scale, q in WHOLE:
        n, dec = scaled_jpeg(img, scale, q)
        if n <= budget:
            break
    return dec, n, {'q': q, 'scale': scale, 'bg': (dec, n), 'roi': None}


def abr_scaled_encoder(budgets):
    """Fair baseline: ABR with the same downscaling fallback that ROI v2 gets."""
    return lambda i, img: whole_frame(img, budgets[i])


def roi2_encoder(model, victim_ids, budgets, scout_conf=0.10, imgsz=960, cache=None,
                 tile=TILE, margin=MARGIN, copies=1):
    """Same interface as streaming.abr_encoder. copies=2 sends the ROI layer twice (loss protection)."""
    cache = {} if cache is None else cache

    def enc(i, img):
        if i not in cache:
            cache[i] = metrics.detect(model, img, scout_conf, imgsz, victim_ids)
        H, W = img.shape[:2]
        # One bit per tile says whether it was picked. Round up to whole bytes.
        side = int(np.ceil(np.ceil(H / tile) * np.ceil(W / tile) / 8))
        for mf, scale, q_lo, q_hi in LADDER:
            tiles = tile_list(img.shape, cache[i], tile, margin * mf)
            if not tiles:
                break
            n_bg, bg = scaled_jpeg(img, scale, q_lo)
            if n_bg + side >= budgets[i]:
                continue
            n_roi, data = encode_tiles(img, tiles, tile, q_hi)
            # A second copy protects detail but also uses part of the same cap.
            total = n_bg + copies * n_roi + side
            if total <= budgets[i]:
                info = {'q_lo': q_lo, 'q_hi': q_hi, 'scale': scale, 'bg': (bg, n_bg + side),
                        'roi': (tiles, data, n_roi, tile, copies)}
                return paste_tiles(bg, tiles, data, tile), total, info
        return whole_frame(img, budgets[i])       # no victim seen, or nothing fits
    return enc
