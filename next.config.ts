import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  serverExternalPackages: ['openai', '@anthropic-ai/sdk', '@napi-rs/canvas'],
  // Knowledge-base markdown is read with fs at runtime; without explicit
  // tracing Vercel won't bundle it into serverless functions and every
  // AI prompt silently loses its knowledge injection.
  outputFileTracingExcludes: {
    '/api/{reels,cron/reels}': ['./trial-output/**/*'],
  },
  outputFileTracingIncludes: {
    '/api/{reels,cron/reels}': [
      './src/lib/reels/fonts/NotoSans.ttf',
      './node_modules/ffmpeg-static/ffmpeg',
      './node_modules/ffprobe-static/bin/linux/x64/ffprobe',
    ],
    '/api/studio/pictures': ['./src/lib/reels/fonts/NotoSans.ttf'],
    '/**': [
      './src/knowledge-base/**/*.md',
      './src/knowledge-base/reference-library/*.json',
      './src/core/knowledge/**/*.md',
      './src/lib/**/*.md',
    ],
  },
};

export default nextConfig;
