// Canonical implementation. Inputs are simultaneous stereo PCM samples.
// Negative temperature = cool, positive = warm. One shared modulator preserves imaging.
public final class ThermalSensor {
    double lowStep = 0;
    double highStep = 0;
    double slew = 0;
    double hop = 0;
    double bias = 0;
    double lowWeight = 0;
    double highWeight = 0;
    double lowL = 0;
    double lowR = 0;
    double highL = 0;
    double highR = 0;
    double power = 0;
    double lowPower = 0;
    double highPower = 0;
    double count = 0;
    double target = 0;
    double temperature = 0;
    double lowRatio = 0;
    double highRatio = 0;
    double left = 0;
    double right = 0;

    public ThermalSensor(double rate, double intercept, double bass, double treble) {
        double g = Math.tan(Math.PI * Math.min(320, rate * 0.20) / rate);
        this.lowStep = g / (1 + g);
        g = Math.tan(Math.PI * Math.min(3200, rate * 0.40) / rate);
        this.highStep = g / (1 + g);
        this.hop = Math.max(1, Math.round(rate * 0.020));
        this.slew = 1 - Math.exp(-1 / (0.18 * rate));
        this.bias = intercept;
        this.lowWeight = bass;
        this.highWeight = treble;
    }

    public void reset() {
        this.lowL = this.lowR = this.highL = this.highR = 0;
        this.power = this.lowPower = this.highPower = this.count = 0;
        this.target = this.temperature = this.lowRatio = this.highRatio = 0;
        this.left = this.right = 0;
    }

    public void process(double l, double r, double depth) {
        // Trapezoidal one-poles. Measure L/R power separately so antiphase bass counts.
        double bassL = this.lowL + this.lowStep * (l - this.lowL);
        double bassR = this.lowR + this.lowStep * (r - this.lowR);
        this.lowL = 2 * bassL - this.lowL;
        this.lowR = 2 * bassR - this.lowR;
        double poleL = this.highL + this.highStep * (l - this.highL);
        double poleR = this.highR + this.highStep * (r - this.highR);
        this.highL = 2 * poleL - this.highL;
        this.highR = 2 * poleR - this.highR;
        double airL = l - poleL;
        double airR = r - poleR;
        this.power += l * l + r * r;
        this.lowPower += bassL * bassL + bassR * bassR;
        this.highPower += airL * airL + airR * airR;
        this.count++;
        if (this.count >= this.hop) {
            double energy = Math.max(1e-20, this.power);
            this.lowRatio = Math.min(1, this.lowPower / energy);
            this.highRatio = Math.min(1, this.highPower / energy);
            double prediction = this.bias + this.lowWeight * this.lowRatio + this.highWeight * this.highRatio;
            // Fade towards neutral at the noise floor, reaching full tracking around -58 dBFS.
            double rms = Math.sqrt(this.power / (2 * this.count));
            double gate = Math.min(1, Math.max(0, (rms - 0.0001) / 0.0012));
            this.target = gate * Math.min(1, Math.max(-1, prediction));
            this.power = this.lowPower = this.highPower = this.count = 0;
        }
        this.temperature += this.slew * (this.target - this.temperature);
        // A continuously modulated two-band tilt. Depth is smoothed by the host.
        double color = depth * this.temperature;
        this.left = l + color * (0.23 * bassL - 0.27 * airL);
        this.right = r + color * (0.23 * bassR - 0.27 * airR);
    }
}
