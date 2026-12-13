const RESOURCE_TABLE = {
  20: [100, 93.8, 86.7, 78.6, 69.5, 59.4, 48.3, 36.4, 24.0, 11.7, 0],
  15: [80.1, 75.8, 70.8, 65.0, 58.3, 50.8, 42.3, 32.8, 22.3, 11.2, 0],
  10: [56.6, 54.3, 51.6, 48.4, 44.5, 39.9, 34.4, 27.9, 20.1, 10.6, 0],
  5: [30.1, 29.3, 28.4, 27.3, 25.9, 24.1, 21.8, 18.8, 14.8, 8.9, 0]
};

function getResourcePct(oversLeft, wicketsLost) {
  const w = Math.max(0, Math.min(10, Number(wicketsLost) || 0));
  const o = Math.max(0, Math.min(20, Number(oversLeft) || 0));
  const keys = [0, 5, 10, 15, 20];
  const table = { 0: Array(11).fill(0), ...RESOURCE_TABLE };
  const upper = keys.find((k) => k >= o) ?? 20;
  const lower = [...keys].reverse().find((k) => k <= o) ?? 0;
  if (upper === lower) return table[upper][w];
  const ratio = (o - lower) / (upper - lower);
  return table[lower][w] + ratio * (table[upper][w] - table[lower][w]);
}

export function calculateDlsTarget({ team1Score, maxOvers, revisedOvers, wicketsLost }) {
  const r1 = getResourcePct(maxOvers, 0);
  const r2 = getResourcePct(revisedOvers, wicketsLost);
  const parScore = Math.floor(Number(team1Score) * (r2 / r1));
  return {
    team1Resources: Number(r1.toFixed(1)),
    team2Resources: Number(r2.toFixed(1)),
    parScore,
    revisedTarget: parScore + 1
  };
}