const assert = require("node:assert/strict");
const summary = require("../static/js/analytics.js");
assert.equal(summary([], "daily"), "");
assert.equal(summary([0, null, NaN], "daily"), "1 daily average · Low 0.0 °C · Mean 0.0 °C · High 0.0 °C");
assert.equal(summary([-2, Infinity, 4], "hourly"), "2 hourly averages · Low -2.0 °C · Mean 1.0 °C · High 4.0 °C · First to last +6.0 °C");
