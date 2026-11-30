// Generated from ThermalSensor.java by BuildSensor.java.
class ThermalSensor {
  lowStep = 0;
  highStep = 0;
  slew = 0;
  hop = 0;
  bias = 0;
  lowWeight = 0;
  highWeight = 0;
  lowL = 0;
  lowR = 0;
  highL = 0;
  highR = 0;
  power = 0;
  lowPower = 0;
  highPower = 0;
  count = 0;
  target = 0;
  temperature = 0;
  lowRatio = 0;
  highRatio = 0;
  left = 0;
  right = 0;
  constructor(rate, intercept, bass, treble) {
    
    let g = Math.tan(Math.PI * Math.min(320, rate * 0.2) / rate);
    this.lowStep = g / (1 + g);
    g = Math.tan(Math.PI * Math.min(3200, rate * 0.4) / rate);
    this.highStep = g / (1 + g);
    this.hop = Math.max(1, Math.round(rate * 0.02));
    this.slew = 1 - Math.exp(-1 / (0.18 * rate));
    this.bias = intercept;
    this.lowWeight = bass;
    this.highWeight = treble;
}
  reset() {
    this.lowL = this.lowR = this.highL = this.highR = 0;
    this.power = this.lowPower = this.highPower = this.count = 0;
    this.target = this.temperature = this.lowRatio = this.highRatio = 0;
    this.left = this.right = 0;
}
  process(l, r, depth) {
    let bassL = this.lowL + this.lowStep * (l - this.lowL);
    let bassR = this.lowR + this.lowStep * (r - this.lowR);
    this.lowL = 2 * bassL - this.lowL;
    this.lowR = 2 * bassR - this.lowR;
    let poleL = this.highL + this.highStep * (l - this.highL);
    let poleR = this.highR + this.highStep * (r - this.highR);
    this.highL = 2 * poleL - this.highL;
    this.highR = 2 * poleR - this.highR;
    let airL = l - poleL;
    let airR = r - poleR;
    this.power += l * l + r * r;
    this.lowPower += bassL * bassL + bassR * bassR;
    this.highPower += airL * airL + airR * airR;
    this.count++;
    if (this.count >= this.hop) {
        let energy = Math.max(1.0E-20, this.power);
        this.lowRatio = Math.min(1, this.lowPower / energy);
        this.highRatio = Math.min(1, this.highPower / energy);
        let prediction = this.bias + this.lowWeight * this.lowRatio + this.highWeight * this.highRatio;
        let rms = Math.sqrt(this.power / (2 * this.count));
        let gate = Math.min(1, Math.max(0, (rms - 1.0E-4) / 0.0012));
        this.target = gate * Math.min(1, Math.max(-1, prediction));
        this.power = this.lowPower = this.highPower = this.count = 0;
    }
    this.temperature += this.slew * (this.target - this.temperature);
    let color = depth * this.temperature;
    this.left = l + color * (0.23 * bassL - 0.27 * airL);
    this.right = r + color * (0.23 * bassR - 0.27 * airR);
}
}
export function createThermalSensor(rate) {
  return new ThermalSensor(rate, 0.012169317325560185, 1.039077647962511, -1.1081429751496052);
}
