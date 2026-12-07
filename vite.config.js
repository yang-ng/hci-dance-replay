import react from '@vitejs/plugin-react'
import { communityFeedPlugin } from './community-feed-server.js'
import { defineConfig, loadEnv } from 'vite'
import { referenceFeedbackPlugin } from './reference-feedback-server.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'GEMINI_')
  return {
    plugins: [
      react(),
      communityFeedPlugin(),
      referenceFeedbackPlugin({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined }),
    ],
  }
})
