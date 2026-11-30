import java.io.*;
import java.nio.file.*;

// Emit a binary double-precision JVM reference for both channels and the control signal.
public class CheckSensor {
    public static void main(String[] args) throws IOException {
        double[] w = BuildSensor.fit();
        int rate = Integer.parseInt(args[0]);
        ThermalSensor sensor = new ThermalSensor(rate, w[0], w[1], w[2]);
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(Files.newInputStream(Path.of(args[1]))));
             DataOutputStream out = new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(Path.of(args[2]))))) {
            while (in.available() >= 8) {
                sensor.process(in.readFloat(), in.readFloat(), .65);
                out.writeDouble(sensor.left); out.writeDouble(sensor.right); out.writeDouble(sensor.temperature);
            }
        }
    }
}
