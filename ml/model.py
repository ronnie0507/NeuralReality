import torch
from torch import nn


class GestureLSTM(nn.Module):
    def __init__(self, mean, scale):
        super().__init__()
        self.register_buffer("mean", mean)
        self.register_buffer("scale", scale)
        self.lstm = nn.LSTM(67, 64, num_layers=2, batch_first=True, dropout=.2)
        self.head = nn.Sequential(nn.Linear(64, 32), nn.ReLU(), nn.Dropout(.3), nn.Linear(32, 7))

    def forward(self, frames):
        sequence, _ = self.lstm((frames - self.mean) / self.scale)
        return self.head(sequence[:, -1, :])


class Probabilities(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, frames):
        return torch.softmax(self.model(frames), dim=-1)
