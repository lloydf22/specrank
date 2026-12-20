// Builds the custom E2B sandbox image ("template") that adds Go, Rust, C#/.NET, Kotlin, Dart, PHP, Ruby, COBOL (GnuCOBOL) and TypeScript
// to E2B's standard code-interpreter image (which already has Python, Node, GCC/G++ and Java 11).
//
//   node --env-file=.env scripts/build-sandbox-image.mjs
//
// Needs E2B_API_KEY. The build runs in E2B's cloud (it has internet access; running sandboxes do not) and takes a while.
// Afterwards set E2B_TEMPLATE=specrank-langs (locally and in Vercel). Without it, languages that need this image stay unavailable.
import { Template, defaultBuildLogger } from "e2b";

const NAME = process.env.E2B_TEMPLATE || "specrank-langs";

const KOTLIN_VERSION = "2.1.0";
const DART_VERSION = "3.6.0";

const template = Template()
  .fromTemplate("code-interpreter-v1")
  .setEnvs({
    DOTNET_ROOT: "/usr/share/dotnet",
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_NOLOGO: "1",
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1",
    GOCACHE: "/home/user/.cache/go-build",
    GOPATH: "/home/user/go",
    GOFLAGS: "-buildvcs=false",
    PATH: "/usr/local/bin:/usr/bin:/bin:/usr/share/dotnet:/opt/kotlinc/bin:/opt/dart-sdk/bin:/usr/local/go/bin",
  })
  // Compilers and interpreters from the distribution.
  .runCmd(
    "apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends golang-go rustc php-cli ruby gnucobol unzip curl ca-certificates xz-utils && rm -rf /var/lib/apt/lists/*",
    { user: "root" },
  )
  // .NET 8 SDK (not packaged by Debian).
  .runCmd(
    "curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh && bash /tmp/dotnet-install.sh --channel 8.0 --install-dir /usr/share/dotnet && ln -sf /usr/share/dotnet/dotnet /usr/local/bin/dotnet && rm /tmp/dotnet-install.sh",
    { user: "root" },
  )
  // Kotlin compiler.
  .runCmd(
    `curl -fsSL https://github.com/JetBrains/kotlin/releases/download/v${KOTLIN_VERSION}/kotlin-compiler-${KOTLIN_VERSION}.zip -o /tmp/kotlin.zip && unzip -q /tmp/kotlin.zip -d /opt && ln -sf /opt/kotlinc/bin/kotlinc /usr/local/bin/kotlinc && rm /tmp/kotlin.zip`,
    { user: "root" },
  )
  // Dart SDK.
  .runCmd(
    `curl -fsSL https://storage.googleapis.com/dart-archive/channels/stable/release/${DART_VERSION}/sdk/dartsdk-linux-x64-release.zip -o /tmp/dart.zip && unzip -q /tmp/dart.zip -d /opt && ln -sf /opt/dart-sdk/bin/dart /usr/local/bin/dart && rm /tmp/dart.zip`,
    { user: "root" },
  )
  // TypeScript compiler (the TypeScript harness strips types with a bundled transpiler; tsc is here for future type-checking).
  .runCmd("npm install -g typescript@5 && ln -sf $(npm prefix -g)/bin/tsc /usr/local/bin/tsc", { user: "root" })
  // Warm the compiler caches as the sandbox user so the first real run is fast and works offline.
  .runCmd(
    "mkdir -p /home/user/warm && cd /home/user/warm && printf 'package main\\nimport (\"fmt\"; \"os\"; \"reflect\"; \"sort\"; \"strings\"; \"math\")\\nfunc main() { fmt.Println(os.Args, reflect.TypeOf(1), sort.Ints, strings.ToUpper(\"a\"), math.Pi) }\\n' > warm.go && go build -o warm_go warm.go && " +
      "dotnet new console -n warm_cs --no-restore >/dev/null && cd warm_cs && dotnet build -c Release -o out >/dev/null && cd .. && " +
      "printf 'void main() { print(1); }\\n' > warm.dart && dart compile exe warm.dart -o warm_dart >/dev/null && " +
      "printf 'fn main() { println!(\"hi\"); }\\n' > warm.rs && rustc -O -o warm_rs warm.rs && " +
      "printf 'fun main() { println(1) }\\n' > warm.kt && kotlinc warm.kt -d warm_kt >/dev/null 2>&1; " +
      "cd /home/user && rm -rf /home/user/warm",
    { user: "user" },
  );

console.log(`Building template "${NAME}"...`);
const info = await Template.build(template, NAME, {
  cpuCount: 2,
  memoryMB: 4096,
  onBuildLogs: defaultBuildLogger({ minLevel: "info" }),
});
console.log("BUILD DONE", JSON.stringify(info));
