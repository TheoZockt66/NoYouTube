import fs from 'node:fs/promises'

const directory = new URL('../supabase/migrations/', import.meta.url)
const files = (await fs.readdir(directory)).filter(name => name.endsWith('.sql')).sort()
const statements = await Promise.all(files.map(async name => {
    const sql = (await fs.readFile(new URL(name, directory), 'utf8')).trim()
        .replace(/^begin;\s*/i, '').replace(/\s*commit;$/i, '')
    return `-- ${name}\n${sql}`
}))
await fs.writeFile(new URL('../supabase-upgrade.sql', import.meta.url), `-- Run on the existing NoYoutube database after reviewing the changes.\n-- Existing notes and videos are retained.\nbegin;\n\n${statements.join('\n\n')}\n\ncommit;\n`)
console.log('supabase-upgrade.sql wurde erstellt.')
