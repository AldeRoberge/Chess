"""Train the masked-view board reader and export it for src/vision/viewCnn.ts.

    python -I ml/train_view.py 45 none     # reads ml/data/view-{train,val,real}.{x,y,xy}

Input: the board as the camera sees it (perspective kept), turned so a8 -> h8 runs left to right, cropped to the board plus
padding with everything outside the outline blacked out, 160x160 greyscale (src/vision/boardView.ts). The training views come
from random camera positions all the way round the board, so the net learns what a full board looks like from any angle.
Output: for each of the 64 squares, 13 classes (empty, then white and black pawn through king).
The network computes features on the camera grid. A shared piece classifier reads those features at the square
centres supplied by calibration. Batch norm is folded on export.
"""
import base64, copy, json, os, sys, time
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

SIDE = 160
CLASSES = 13
EPOCHS = int(sys.argv[1]) if len(sys.argv) > 1 else 30
REAL = sys.argv[2] if len(sys.argv) > 2 else "none"
OUT = os.environ.get("OUT", "src/vision/typedViewCnn.weights.json")
CHECK = os.environ.get("CHECK", "ml/data/typedViewCnn.check.json")
DEV = torch.device("cuda" if torch.cuda.is_available() else "cpu")
torch.backends.cudnn.benchmark = DEV.type == "cuda"
torch.set_float32_matmul_precision("high")
torch.manual_seed(0)
np.random.seed(0)


def load(name):
    x = np.fromfile(f"ml/data/view-{name}.x", dtype=np.uint8).reshape(-1, 1, SIDE, SIDE)
    y = np.fromfile(f"ml/data/view-{name}.y", dtype=np.uint8).astype(np.int64).reshape(-1, 64)
    if len(x) != len(y) or len(y) == 0 or y.max() >= CLASSES:
        raise ValueError(f"Inconsistent images or labels in view-{name}")
    centres = np.fromfile(f"ml/data/view-{name}.xy", dtype="<f4").reshape(-1, 64, 2)
    if len(centres) != len(x) or not np.isfinite(centres).all():
        raise ValueError(f"Missing or invalid square centres in view-{name}.xy")
    return tuple(torch.from_numpy(data).to(DEV) for data in (x, y, centres))


def f32(x):
    return x.float() / 127.5


class Net(nn.Module):
    SPEC = [(1, 16, 2), (16, 24, 2), (24, 32, 1), (32, 48, 2), (48, 64, 1), (64, 64, 1)]
    STRIDE = 8

    def __init__(self):
        super().__init__()
        self.convs = nn.ModuleList([nn.Conv2d(i, o, 3, stride=s, padding=1) for i, o, s in self.SPEC])
        self.bns = nn.ModuleList([nn.BatchNorm2d(o) for _, o, _ in self.SPEC])
        self.fc1 = nn.Linear(64, 64)
        self.fc2 = nn.Linear(64, CLASSES)

    def forward(self, x, centres):
        for c, b in zip(self.convs, self.bns):
            x = F.relu(b(c(x)))
        # Strided, centred convolution samples source indices 0, stride, 2*stride, ...
        grid = 2 * (centres / self.STRIDE + 0.5) / x.shape[-1] - 1
        features = F.grid_sample(x.float(), grid.unsqueeze(2), padding_mode="border", align_corners=False)
        return self.fc2(F.relu(self.fc1(features.squeeze(-1).transpose(1, 2)))).transpose(1, 2)


def augment(x, centres):
    n = x.shape[0]
    x = x * (0.85 + 0.3 * torch.rand(n, 1, 1, 1, device=x.device)) + 0.06 * torch.randn(n, 1, 1, 1, device=x.device)
    x = x + 0.03 * torch.randn_like(x)
    dx, dy = np.random.randint(-3, 4, 2)    # the outline is never placed exactly
    return torch.roll(x, shifts=(int(dy), int(dx)), dims=(2, 3)), centres + centres.new_tensor([dx, dy])


def evaluate(net, x, y, centres):
    net.eval()
    with torch.no_grad():
        logits = torch.cat([net(f32(x[i:i + 256]), centres[i:i + 256]) for i in range(0, len(x), 256)])
        pred = logits.argmax(1)
        groups = torch.stack([logits[:, 0], logits[:, 1:7].logsumexp(1), logits[:, 7:13].logsumexp(1)], 1)
        colour = torch.where(y == 0, 0, torch.where(y <= 6, 1, 2))
    ok = pred == y
    occ = y > 0
    return {"square": ok.float().mean().item(), "colour": (groups.argmax(1) == colour).float().mean().item(), "boards": ok.all(1).float().mean().item(),
            "piece": ok[occ].float().mean().item(), "empty": ok[~occ].float().mean().item()}


def line(st):
    return f"squares {st['square']:.4f} colour {st['colour']:.4f} boards {st['boards']:.3f} pieces {st['piece']:.3f} empty {st['empty']:.3f}"


def fold(conv, bn):
    s = bn.weight / torch.sqrt(bn.running_var + bn.eps)
    return conv.weight * s.view(-1, 1, 1, 1), (conv.bias - bn.running_mean) * s + bn.bias


def pack(t):
    return base64.b64encode(t.detach().cpu().numpy().astype("<f4").tobytes()).decode()


train_sets = [load(name) for name in os.environ.get("TRAIN", "train").split(",")]
xt, yt, ct = (torch.cat(parts) for parts in zip(*train_sets))
xv, yv, cv = load("val")
xr, yr, cr = load("real")
if REAL != "none":
    xa, ya, ca = load("realaug")
    xt, yt, ct = (torch.cat([old] + [augmented] * 3) for old, augmented in [(xt, xa), (yt, ya), (ct, ca)])
print(f"train {len(xt)} val {len(xv)} real {len(xr)}")
net = Net().to(device=DEV, memory_format=torch.channels_last)
print("device", DEV, "params", sum(p.numel() for p in net.parameters()), flush=True)
BATCH = 64
opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, float(os.environ.get("MAX_LR", "0.003")), total_steps=EPOCHS * (len(xt) // BATCH))
best = -1.0; best_state = None; best_epoch = 0
t0 = time.time()
for ep in range(EPOCHS):
    net.train()
    perm = torch.randperm(len(xt), device=DEV)
    for i in range(0, len(perm) - BATCH + 1, BATCH):
        idx = perm[i:i + BATCH]
        with torch.autocast(device_type=DEV.type, dtype=torch.bfloat16, enabled=DEV.type == "cuda"):
            loss = F.cross_entropy(net(*augment(f32(xt[idx]), ct[idx])), yt[idx], label_smoothing=0.02)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
    vs = evaluate(net, xv, yv, cv)
    rs = evaluate(net, xr, yr, cr)
    if vs["square"] > best:
        best = vs["square"]; best_state = copy.deepcopy(net.state_dict()); best_epoch = ep + 1
    print(f"epoch {ep + 1:2d} loss {loss.item():.3f} val {line(vs)} | real {line(rs)} ({time.time() - t0:.0f}s)", flush=True)

net.load_state_dict(best_state)
print("Selected best validation epoch", best_epoch)
vs = evaluate(net, xv, yv, cv); rs = evaluate(net, xr, yr, cr)
print("val", line(vs)); print("real", line(rs))
net.eval()
layers = []
for c, b in zip(net.convs, net.bns):
    w, bias = fold(c, b)
    layers.append({"k": 3, "in": c.in_channels, "out": c.out_channels, "stride": c.stride[0], "relu": True, "w": pack(w), "b": pack(bias)})
layers.append({"k": 0, "in": net.fc1.in_features, "out": net.fc1.out_features, "stride": 1, "relu": True, "w": pack(net.fc1.weight), "b": pack(net.fc1.bias)})
layers.append({"k": 0, "in": net.fc2.in_features, "out": net.fc2.out_features, "stride": 1, "relu": False, "w": pack(net.fc2.weight), "b": pack(net.fc2.bias)})
sample = f32(xv[:2])
torch.backends.cudnn.allow_tf32 = False
torch.set_float32_matmul_precision("highest")
with torch.no_grad():
    logits = net(sample, cv[:2])
json.dump({"side": SIDE, "classes": CLASSES, "squareCentres": True, "layers": layers, "val": vs["square"], "real": rs["square"]}, open(OUT, "w"), separators=(",", ":"))
json.dump({"x": sample.flatten().tolist(), "xy": cv[:2].flatten().tolist(), "logits": logits.flatten().tolist()}, open(CHECK, "w"))
print("wrote", OUT)
