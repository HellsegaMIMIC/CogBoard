"""Whitelisted, stateless CPU training for CogBoard's native science service.

The board owns a bounded JSON checkpoint. No process-global model, Python code,
pickle, file, device or library names are accepted from a board. A failed job
cannot alter the caller's previous checkpoint.
"""
import hashlib
import json
import math

from worker import check

MAX_WIDTH = 16
MAX_LAYERS = 6
MAX_PARAMETERS = 192
MAX_ROWS = 96
MAX_STEPS = 25
MAX_TOTAL_STEPS = 100_000
MAX_SAMPLE_ABS = 1e6
MAX_STATE_ABS = 1e50
ACTIVATIONS = ("linear", "relu", "tanh", "sigmoid", "softmax")
OPTIMIZERS = ("sgd", "adam")
LOSSES = ("mse", "bce", "crossEntropy")


def exactly(value, fields, label, code="NN_SCHEMA"):
    check(type(value) is dict and value.keys() == set(fields), code,
          f"{label}的字段不符合要求。")
    return value


def integer(value, lo, hi, label, code="NN_LIMIT"):
    check(type(value) is int and lo <= value <= hi, code, f"{label}须是 {lo} 到 {hi} 的整数。")
    return value


def numeric(value, lo, hi, label, code="NN_VALUE"):
    # Comparing first also rejects arbitrary-size integers without a float cast.
    check(type(value) in (float, int) and lo <= value <= hi, code,
          f"{label}须是 {lo:g} 到 {hi:g} 的有限实数。")
    normalized = float(value)
    return 0.0 if not normalized else normalized


def vector(value, width, cap, label, code="NN_SHAPE"):
    check(type(value) is list and len(value) == width, code, f"{label}应有 {width} 个分量。")
    return [numeric(v, -cap, cap, label, code if code == "NN_CHECKPOINT" else "NN_VALUE") for v in value]


def matrix(value, rows, width, cap, label, code="NN_SHAPE"):
    check(type(value) is list and len(value) == rows, code, f"{label}应有 {rows} 行。")
    return [vector(row, width, cap, label, code) for row in value]


def read_config(inputs):
    net = exactly(inputs.get("network"), ("inputSize", "layers"), "网络")
    width = integer(net["inputSize"], 1, MAX_WIDTH, "输入维度")
    check(type(net["layers"]) is list and 1 <= len(net["layers"]) <= MAX_LAYERS,
          "NN_LIMIT", f"网络需包含 1 到 {MAX_LAYERS} 层。")
    lspec = []
    prev, parameter_count = width, 0
    for raw in net["layers"]:
        layer = exactly(raw, ("size", "activation"), "网络层")
        size = integer(layer["size"], 1, MAX_WIDTH, "层宽")
        act = layer["activation"]
        check(act in ACTIVATIONS, "NN_SCHEMA", "不支持该激活函数。")
        check(act != "softmax" or size >= 2, "NN_SHAPE", "Softmax 至少需要两个分量。")
        parameter_count += (prev + 1) * size
        lspec.append((prev, size, act))
        prev = size
    check(parameter_count <= MAX_PARAMETERS, "NN_LIMIT",
          f"教学网络最多 {MAX_PARAMETERS} 个可训练参数（含偏置）。")
    d = exactly(inputs.get("dataset"), ("features", "targets", "split"), "数据集")
    check(type(d["features"]) is list and 1 <= len(d["features"]) <= MAX_ROWS,
          "NN_LIMIT", f"数据集需有 1 到 {MAX_ROWS} 行。")
    count = len(d["features"])
    features = matrix(d["features"], count, width, MAX_SAMPLE_ABS, "特征")
    targets = matrix(d["targets"], count, prev, MAX_SAMPLE_ABS, "标签")
    split = d["split"]
    check(type(split) is list and len(split) == count and
          all(s in ("train", "validation") for s in split) and "train" in split,
          "NN_SPLIT", "每行须标为训练或验证，至少保留一行训练样本。")
    s = exactly(inputs.get("settings"), ("learningRate", "optimizer", "loss", "seed"), "训练设置")
    lr = numeric(s["learningRate"], 1e-6, 1, "学习率")
    optimizer, loss = s["optimizer"], s["loss"]
    check(optimizer in OPTIMIZERS and loss in LOSSES, "NN_SCHEMA", "不支持该优化器或损失函数。")
    seed = integer(s["seed"], 0, 2**31 - 1, "种子")
    if loss == "bce":
        check(lspec[-1][-1] == "sigmoid" and
              all(0 <= v <= 1 for row in targets for v in row),
              "NN_TARGET", "二元交叉熵使用 Sigmoid 输出，标签各分量须在 0 到 1 之间。")
    if loss == "crossEntropy":
        check(prev >= 2 and lspec[-1][-1] in ("linear", "softmax") and
              all(all(0 <= v <= 1 for v in row) and abs(math.fsum(row) - 1) < 1e-6
                  for row in targets), "NN_TARGET",
              "多类交叉熵使用线性或 Softmax 输出（至少两类），每行标签须为和等于 1 的概率向量。")
    steps = integer(inputs.get("steps"), 0, MAX_STEPS, "单次训练步数")
    sample_index = integer(inputs.get("sampleIndex", 0), 0, count - 1, "探查行")
    # Learning rate may change between batches; this does not reset Adam moments.
    # All data, split, objective, optimizer, topology and seed are bound.
    config = (lspec, features, targets, split, optimizer, loss, seed)
    fingerprint = hashlib.sha256(json.dumps(config, separators=(",", ":"),
                                             allow_nan=False).encode()).hexdigest()
    return width, lspec, features, targets, split, lr, optimizer, loss, seed, steps, sample_index, fingerprint


def finite_tensor(torch, tensor, label, cap=MAX_STATE_ABS):
    check(torch.isfinite(tensor).all().item() and tensor.detach().abs().max().item() <= cap,
          "NN_DIVERGED", f"{label}超出教学计算安全范围；请降低学习率或缩放数据。")
    return tensor


def training_job(inputs):
    import torch
    from torch.nn import functional as F

    width, spec, features, targets, split, lr, opt_name, loss_name, seed, steps, sample_index, fp = read_config(inputs)
    dtype = torch.float64
    device = torch.device("cpu")
    x = torch.tensor(features, dtype=dtype, device=device)
    y = torch.tensor(targets, dtype=dtype, device=device)
    train = [i for i, v in enumerate(split) if v == "train"]
    validation = [i for i, v in enumerate(split) if v == "validation"]
    x_train, y_train = x[train], y[train]
    if validation:
        x_validation, y_validation = x[validation], y[validation]

    def make_parameter(shape, bound):
        value = torch.empty(shape, dtype=dtype, device=device)
        value.uniform_(-bound, bound, generator=random)
        return torch.nn.Parameter(value)

    # Isolated generator: no process-global RNG or job state.
    random = torch.Generator(device=device).manual_seed(seed)
    layers = []
    for prev, size, activation in spec:
        bound = 1 / math.sqrt(prev)
        layers.append((make_parameter((size, prev), bound), make_parameter((size,), bound), activation))
    params = [p for w, b, _ in layers for p in (w, b)]
    optimizer = (torch.optim.SGD(params, lr=lr, foreach=False) if opt_name == "sgd" else
                 torch.optim.Adam(params, lr=lr, foreach=False, fused=False))
    start = 0
    if (cp := inputs.get("checkpoint")) is not None:
        checkpoint = exactly(cp, ("version", "fingerprint", "step", "parameters", "optimizerState"),
                             "训练检查点", "NN_CHECKPOINT")
        check(type(checkpoint["version"]) is int and checkpoint["version"] == 1
              and checkpoint["fingerprint"] == fp,
              "NN_CHECKPOINT", "检查点的网络、数据划分、损失、优化器或种子已变；请重置训练。")
        start = integer(checkpoint["step"], 0, MAX_TOTAL_STEPS, "检查点步数", "NN_CHECKPOINT")
        stored = checkpoint["parameters"]
        check(type(stored) is list and len(stored) == len(params), "NN_CHECKPOINT", "检查点参数数量不匹配。")

        def restore(value, p, label):
            shape = tuple(p.shape)
            checked = (matrix(value, *shape, MAX_STATE_ABS, label, "NN_CHECKPOINT") if len(shape) == 2 else
                       vector(value, shape[0], MAX_STATE_ABS, label, "NN_CHECKPOINT"))
            return torch.tensor(checked, dtype=dtype, device=device)

        with torch.no_grad():
            for p, previous in zip(params, stored):
                p.copy_(restore(previous, p, "参数"))
        opt_state = checkpoint["optimizerState"]
        if opt_name == "adam" and start > 0:
            check(type(opt_state) is list and len(opt_state) == len(params),
                  "NN_CHECKPOINT", "Adam 检查点状态数量不匹配。")
            for p, previous in zip(params, opt_state):
                moment = exactly(previous, ("mean", "variance"), "Adam 动量", "NN_CHECKPOINT")
                first, second = restore(moment["mean"], p, "一阶动量"), restore(moment["variance"], p, "二阶动量")
                check((second >= 0).all().item(), "NN_CHECKPOINT", "Adam 二阶矩不能为负。")
                optimizer.state[p].update(step=torch.tensor(float(start), dtype=torch.float32, device=device),
                                          exp_avg=first, exp_avg_sq=second)
        else:
            check(type(opt_state) is list and not opt_state, "NN_CHECKPOINT", "该检查点不应包含优化器状态。")
    check(start + steps <= MAX_TOTAL_STEPS, "NN_LIMIT", "总训练步数超过教学范围。")

    def forward(source):
        values, sums = [], []
        for w, b, activation in layers:
            z = finite_tensor(torch, F.linear(source, w, b), "加权和")
            source = (z if activation == "linear" else torch.relu(z) if activation == "relu" else
                      torch.tanh(z) if activation == "tanh" else torch.sigmoid(z) if activation == "sigmoid" else
                      torch.softmax(z, dim=-1))
            sums.append(z)
            values.append(source)
        return source, sums, values

    def objective(prediction, target):
        if loss_name == "mse":
            result = F.mse_loss(prediction, target)
        elif loss_name == "bce":
            result = F.binary_cross_entropy(prediction, target)
        elif spec[-1][-1] == "linear":
            result = F.cross_entropy(prediction, target)
        else:
            # Explicit Softmax stays on the differentiable graph as a probability
            # node, so its dL/da is observed rather than reconstructed. Never
            # silently clamp away a loss at a representational underflow.
            used = torch.where(target > 0, prediction, torch.ones_like(prediction))
            check((used > 0).all().item(), "NN_DIVERGED",
                  "Softmax 概率下溢，无法追踪交叉熵；请缩放数据或改用线性 logits 输出。")
            result = -(target * used.log()).sum(dim=-1).mean()
        return finite_tensor(torch, result, "损失")

    def evaluate(batch, target):
        return objective(forward(batch)[0], target)

    def metrics(step):
        with torch.no_grad():
            return {"step": step, "trainingLoss": evaluate(x_train, y_train).item(),
                    "validationLoss": evaluate(x_validation, y_validation).item() if validation else None}

    history = [metrics(start)]
    for delta in range(1, steps + 1):
        optimizer.zero_grad(set_to_none=True)
        loss = evaluate(x_train, y_train)
        loss.backward()
        for p in params:
            finite_tensor(torch, p.grad, "训练梯度")
        optimizer.step()
        for p in params:
            finite_tensor(torch, p, "网络参数")
        history.append(metrics(start + delta))

    # Checkpoint comes from the same updated parameters used for single-row trace.
    # Trace never takes an optimizer step; a validation row can be inspected too.
    end = start + steps
    adam = []
    if opt_name == "adam" and end:
        adam = [{"mean": finite_tensor(torch, optimizer.state[p]["exp_avg"], "一阶动量").tolist(),
                 "variance": finite_tensor(torch, optimizer.state[p]["exp_avg_sq"], "二阶动量").tolist()}
                for p in params]
    checkpoint = {"version": 1, "fingerprint": fp, "step": end,
                  "parameters": [p.detach().tolist() for p in params], "optimizerState": adam}

    inspected = x[sample_index:sample_index + 1].detach().requires_grad_(True)
    sample_target = y[sample_index:sample_index + 1]
    output, sums, acts = forward(inspected)
    sample_loss = objective(output, sample_target)
    gradients = torch.autograd.grad(sample_loss, [inspected, *params, *sums, *acts])
    for g in gradients:
        finite_tensor(torch, g, "单样本梯度")
    n = len(layers)
    param_grad, sum_grad, act_grad = gradients[1:1+2*n], gradients[1+2*n:1+3*n], gradients[1+3*n:]

    def row(tensor):
        return tensor.detach()[0].tolist()

    trace = {
        "phase": "after", "step": end, "sampleIndex": sample_index, "split": split[sample_index],
        "input": row(inspected), "target": row(sample_target), "output": row(output), "loss": sample_loss.item(),
        "inputGradient": row(gradients[0]),
        "layers": [
            {"weights": w.detach().tolist(), "bias": b.detach().tolist(),
             "preactivation": row(sums[i]), "activation": row(acts[i]),
             "preactivationGradient": row(sum_grad[i]), "activationGradient": row(act_grad[i]),
             "reluKinks": [j for j, z in enumerate(row(sums[i])) if z == 0] if act == "relu" else [],
             "weightGradient": param_grad[2*i].tolist(), "biasGradient": param_grad[2*i+1].tolist()}
            for i, (w, b, act) in enumerate(layers)
        ]
    }
    return {"type": "nnRun", "shape": [width, spec[-1][1]], "value": {
        "checkpoint": checkpoint, "step": end, "history": history, "trace": trace},
        "diagnostics": {"method": "torch.autograd.grad + torch.optim." + optimizer.__class__.__name__,
                        "dtype": "float64", "device": str(device), "trainRows": len(train),
                        "validationRows": len(validation), "parameterCount": sum(p.numel() for p in params)}}
