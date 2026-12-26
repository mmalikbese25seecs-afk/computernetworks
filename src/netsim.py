"""
netsim.py - Stage 3: packet-level link simulation (delay + packet loss), pure Python.
  * A frame's budget is what the link can carry in one frame period -> link rate = budget * FPS.
  * Each layer is cut into 1200-byte packets (+40 bytes header). Frames queue behind each other.
  * A frame arriving after the deadline is useless (all its victims are missed).
  * Loss: 'bernoulli' (independent) or 'gilbert' (Gilbert-Elliott, bursts of ~4 packets).
  * Assumption: each packet is independently decodable (like JPEG restart intervals), so a lost
    packet only greys out its strip of the background, or loses the ROI tiles it carried.
"""
import numpy as np
import roi_v2

PAYLOAD, HEADER, FPS, PROP = 1200, 40, 2, 0.05
DEADLINE = PROP + 1.2 / FPS


# Keep the last state between packets so a burst can cross a frame boundary.
class Loss:
    def __init__(self, rate, model, seed):
        self.rate, self.model, self.bad = rate, model, False
        self.rng = np.random.RandomState(seed)

    def lost(self, n):
        """Return a True/False array: which of the next n packets are lost."""
        if self.rate == 0:
            return np.zeros(n, bool)
        if self.model == 'bernoulli':
            return self.rng.rand(n) < self.rate
        leave = 0.25                                       # bad -> good
        enter = self.rate * leave / (1 - self.rate)        # good -> bad
        out = np.zeros(n, bool)
        for k in range(n):
            self.bad = (self.rng.rand() >= leave) if self.bad else (self.rng.rand() < enter)
            out[k] = self.bad
        return out


# Track when the last packet leaves. The next frame may have to wait.
class Link:
    def __init__(self, rate, model, seed):
        self.loss, self.free = Loss(rate, model, seed), 0.0

    def send(self, i, info, budget):
        """Send frame i. Returns (image the receiver gets or None, delay in seconds or None, damaged?)."""
        bg, n_bg = info['bg']
        roi = info['roi']
        p_bg = max(1, int(np.ceil(n_bg / PAYLOAD)))
        p_roi = int(np.ceil(roi[2] / PAYLOAD)) if roi else 0
        copies = roi[4] if roi else 0
        wire = n_bg + (roi[2] * copies if roi else 0) + HEADER * (p_bg + p_roi * copies)
        t = i / FPS
        # The sender waits if the last frame is still on the link.
        start = max(t, self.free)
        if start - t + PROP > DEADLINE:                    # already too old: sender skips it
            return None, None, True
        self.free = start + wire / (budget * FPS)
        delay = self.free + PROP - t
        lost_bg = self.loss.lost(p_bg)
        if roi:
            lost_roi = self.loss.lost(p_roi)
            for _ in range(copies - 1):                    # duplicate is sent later; lost only if both lost
                lost_roi &= self.loss.lost(p_roi)
        if delay > DEADLINE:
            return None, delay, True
        damaged = lost_bg.any() or (roi is not None and lost_roi.any())
        if lost_bg.any():
            bg = bg.copy()
            H = bg.shape[0]
            for k in np.where(lost_bg)[0]:
                bg[k * H // p_bg:(k + 1) * H // p_bg] = 128
        if not roi:
            return bg, delay, damaged
        tiles, data, _, tile, _ = roi
        m = len(tiles)
        # A tile needs every packet that carries a piece of it.
        keep = [not lost_roi[k * p_roi // m:int(np.ceil((k + 1) * p_roi / m))].any() for k in range(m)]
        return roi_v2.paste_tiles(bg, tiles, data, tile, keep), delay, damaged
