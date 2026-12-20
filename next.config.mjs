/** @type {import('next').NextConfig} */
const nextConfig = {
  // Verification builds use NEXT_DIST_DIR=.next-check so they never overwrite a running dev server's .next folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  // Baseline hardening. Camera, microphone and screen capture stay allowed for our own pages (proctored exams need them).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()" },
        ],
      },
    ];
  },
  // The Tier-1 proctoring detector loads this model from disk at runtime (the real route and the admin debug screen's route).
  outputFileTracingIncludes: { "/api/proctor/verify-frame": ["./models/**"], "/api/admin/debug/proctor-frame": ["./models/**"] },
  // Keep each serverless function well under Vercel's ~250 MB limit. Measured with a build (largest function ~83 MB, typical ~22 MB).
  // onnxruntime-node ships every platform plus a 271 MB CUDA provider (~566 MB total); keep only what a linux-x64 CPU server loads.
  outputFileTracingExcludes: {
    "/*": [
      // Never bundle local candidate recordings (the storage path is built at runtime, so the tracer follows it).
      "./.proctor-data/**",
      // Keep only the Prisma engine Vercel runs (rhel); the Windows and Debian ones are for local development.
      "./node_modules/.prisma/client/query_engine-windows.dll.node",
      "./node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node",
      // Any route that imports the detector: drop other platforms and the GPU providers.
      "./node_modules/onnxruntime-node/bin/napi-v6/darwin/**",
      "./node_modules/onnxruntime-node/bin/napi-v6/win32/**",
      "./node_modules/onnxruntime-node/bin/napi-v6/linux/arm64/**",
      "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/libonnxruntime_providers_cuda.so",
      "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/libonnxruntime_providers_tensorrt.so",
    ],
  },
  serverExternalPackages: ["@prisma/client", "@e2b/code-interpreter", "onnxruntime-node"],
};
export default nextConfig;
