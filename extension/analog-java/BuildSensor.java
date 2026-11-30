import com.sun.source.tree.*;
import com.sun.source.util.JavacTask;
import javax.tools.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;

// java analog-java/BuildSensor.java   (from the extension root, JDK 17+)
// The only browser adaptation is erasing numeric Java types. DSP expressions come
// from javac's syntax tree. No runtime compiler, reflection, eval or remote models.
public class BuildSensor {
    static double[] fit() {
        // Authored timbre anchors: low-band energy ratio, high-band ratio, target.
        double[][] examples = {{.98,.00,1}, {.78,.01,.85}, {.62,.06,.60}, {.40,.08,.36},
            {.20,.12,.10}, {.09,.12,0}, {.18,.31,-.14}, {.10,.50,-.52},
            {.02,.70,-.75}, {.00,.94,-1}, {.46,.44,0}, {.03,.02,0}};
        double[] w = new double[3];
        for (int epoch = 0; epoch < 4000; epoch++) {
            double[] grad = {0, 0.01*w[1], 0.01*w[2]};
            for (double[] x : examples) {
                double e = w[0] + w[1]*x[0] + w[2]*x[1] - x[2];
                grad[0] += e; grad[1] += e*x[0]; grad[2] += e*x[1];
            }
            for (int i=0; i<3; i++) w[i] -= 0.08*grad[i]/examples.length;
        }
        return w;
    }

    public static void main(String[] args) throws Exception {
        Path src = Path.of("analog-java/ThermalSensor.java");
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        try (StandardJavaFileManager files = compiler.getStandardFileManager(null, Locale.ROOT, null)) {
            JavacTask task = (JavacTask)compiler.getTask(null, files, null, List.of("-proc:none"),
                null, files.getJavaFileObjects(src.toFile()));
            CompilationUnitTree unit = task.parse().iterator().next();
            task.analyze();
            ClassTree cls = (ClassTree)unit.getTypeDecls().get(0);
            StringBuilder out = new StringBuilder("// Generated from ThermalSensor.java by BuildSensor.java.\nclass ThermalSensor {\n");
            for (Tree member : cls.getMembers()) {
                if (member instanceof VariableTree field && field.getType().toString().equals("double")) {
                    out.append("  ").append(field.getName()).append(" = ").append(field.getInitializer()).append(";\n");
                } else if (member instanceof MethodTree method) {
                    String params = method.getParameters().stream().map(p -> {
                        if (!p.getType().toString().equals("double")) throw new IllegalArgumentException(p.toString());
                        return p.getName().toString();
                    }).collect(Collectors.joining(", "));
                    String name = method.getName().toString();
                    String body = method.getBody().toString().replace("super();", "").replaceAll("\\bdouble ", "let ");
                    out.append("  ").append(name.equals("<init>") ? "constructor" : name)
                       .append("(").append(params).append(") ").append(body).append("\n");
                } else throw new IllegalArgumentException(member.toString());
            }
            String weights = Arrays.stream(fit()).mapToObj(Double::toString).collect(Collectors.joining(", "));
            out.append("}\nexport function createThermalSensor(rate) {\n  return new ThermalSensor(rate, ")
               .append(weights).append(");\n}\n");
            Files.writeString(Path.of("thermal-sensor.mjs"), out);
        }
    }
}
