import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Only metadata is needed. Ignore files that disappear during a cleanup,
// but report other I/O failures instead of displaying misleading zeroes.
async function list(dir) {
  try { return await readdir(dir, { withFileTypes: true }) }
  catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

async function bytesIn(dir, files) {
  let bytes = 0
  for (const file of files) {
    const path = join(dir, file.name)
    if (file.isDirectory()) bytes += await bytesIn(path, await list(path))
    if (!file.isFile()) continue
    try {
      const info = await lstat(path)
      if (info.isFile()) bytes += info.size
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return bytes
}

export async function conversationStats(ctx) {
  const root = ctx.sessionPersistence.root
  const dirs = []
  for (const project of await list(root)) {
    if (!project.isDirectory()) continue
    const path = join(root, project.name)
    for (const session of await list(path)) {
      if (session.isDirectory()) dirs.push(join(path, session.name))
    }
  }
  let sessions = 0
  let totalBytes = 0
  // Bound concurrent filesystem work even for profiles with many conversations.
  for (let i = 0; i < dirs.length; i += 8) {
    await Promise.all(dirs.slice(i, i + 8).map(async dir => {
      const files = await list(dir)
      if (!files.some(f => f.isFile() && /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(f.name))) return
      const bytes = await bytesIn(dir, files)
      sessions++
      totalBytes += bytes
    }))
  }
  return { sessions, archived: new Set(ctx.workspaceRegistry.archivedSessionIds).size, totalBytes }
}
