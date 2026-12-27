function summarizeTemperatures(values, mode) {
  const samples = values.filter(Number.isFinite);
  const count = samples.length;
  if (!count) return "";
  const unit = mode === "hourly" ? "hourly" : "daily";
  const mean = samples.reduce((a,b) => a+b, 0) / count;
  const delta = samples[count-1] - samples[0];
  const change = count > 1 ? " · First to last " + (delta > 0 ? "+" : "") + delta.toFixed(1) + " °C" : "";
  return count + " " + unit + (count === 1 ? " average" : " averages") +
    " · Low " + Math.min(...samples).toFixed(1) + " °C · Mean " + mean.toFixed(1) +
    " °C · High " + Math.max(...samples).toFixed(1) + " °C" + change;
}
if (typeof module !== "undefined") module.exports = summarizeTemperatures;
