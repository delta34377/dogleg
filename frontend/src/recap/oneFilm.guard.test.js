// One film (founder, 2026-12-05): what the golfer watches is what the
// video and the poster show, so no screen ever says a part is different in
// the video, and there is no preview of "what friends see". A guard over
// the film's source (the engine and its screens; test files excepted,
// which name these words to check they are gone).

const fs = require('fs')
const path = require('path')

const GONE = ['Different in your video', 'Not in your video', 'What friends see', 'Preview what friends see', 'recap_preview_friends']

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sources(full)
    return /\.js$/.test(entry.name) && !/\.test\.js$/.test(entry.name) ? [full] : []
  })
}

test('no chip, preview or "what friends see" wording is left in the film\'s source', () => {
  const files = [
    ...sources(__dirname),
    ...sources(path.join(__dirname, '../components/recap')),
    path.join(__dirname, '../components/YearRecap.js'),
  ]
  expect(files.length).toBeGreaterThan(30)
  const found = files.flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8')
    return GONE.filter((words) => text.includes(words)).map((words) => `${path.relative(path.join(__dirname, '..'), file)}: ${words}`)
  })
  expect(found).toEqual([])
})

test('the share-safe split is gone: no audience, share film or share-safe module', () => {
  expect(fs.existsSync(path.join(__dirname, 'audience.js'))).toBe(false)
  expect(fs.existsSync(path.join(__dirname, 'shareSafe.js'))).toBe(false)
  const engine = sources(__dirname).map((file) => fs.readFileSync(file, 'utf8')).join('\n')
  expect(engine).not.toMatch(/forAudience|shareSafeFilm|shareSafeRecap|notInVideo|NotSharePlan|pickShareHero/)
})
