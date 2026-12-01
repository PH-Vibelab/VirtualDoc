import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { handleApi } from './api.ts'

export function documentsApi(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
    void handleApi(req, res)
      .then((handled) => {
        if (!handled) next()
      })
      .catch(next)
  }

  return {
    name: 'documents-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}
