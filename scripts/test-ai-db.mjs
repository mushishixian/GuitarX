import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { SqliteAiStore } from '../server/sqlitePlugin.ts'

let passed = 0
function test(name, fn) {
  try {
    fn()
    passed += 1
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guitarx-db-test-'))
const dbFile = path.join(tmpDir, 'test.db')

try {
  test('initializes empty database and saves/reads AI settings', () => {
    const store = new SqliteAiStore(dbFile)
    assert.equal(store.getSettings(), null)
    assert.equal(store.countQa(), 0)

    const saved = store.saveSettings({
      provider: 'deepseek',
      apiKey: 'sk-test-123456',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      updatedAt: 1700000000000,
    })
    assert.equal(saved.provider, 'deepseek')
    assert.equal(saved.apiKey, 'sk-test-123456')

    const reloaded = store.getSettings()
    assert.deepEqual(reloaded, saved)

    const updated = store.saveSettings({
      provider: 'openai',
      apiKey: 'sk-openai-789',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      updatedAt: 1700000001000,
    })
    assert.deepEqual(store.getSettings(), updated)
    store.close()
  })

  test('persists settings and Q&A across close and reopen', () => {
    const store1 = new SqliteAiStore(dbFile)
    const qa1 = store1.insertQa({
      lessonId: 'spider-1',
      lessonTitle: '爬格子基础',
      question: '为什么小指总是按不响？',
      answer: '把拇指稍微往下放，手腕向前送一点，用指尖垂直压弦。',
      provider: 'deepseek',
      model: 'deepseek-chat',
      createdAt: 1000,
    })
    const qa2 = store1.insertQa({
      lessonId: 'chord-c-g',
      lessonTitle: 'C 与 G 和弦转换',
      question: '换和弦总是慢半拍怎么办？',
      answer: '先用 50 BPM 做空中预备手型练习，保持指尖靠近品柱。',
      provider: 'openai',
      model: 'gpt-4o-mini',
      createdAt: 2000,
    })
    assert.equal(store1.countQa(), 2)
    assert.equal(store1.countQa('spider-1'), 1)
    store1.close()

    const store2 = new SqliteAiStore(dbFile)
    const settings = store2.getSettings()
    assert.equal(settings?.provider, 'openai')
    assert.equal(settings?.apiKey, 'sk-openai-789')

    const all = store2.listQa()
    assert.equal(all.length, 2)
    assert.equal(all[0].id, qa2.id)
    assert.equal(all[1].id, qa1.id)

    const onlySpider = store2.listQa({ lessonId: 'spider-1' })
    assert.equal(onlySpider.length, 1)
    assert.equal(onlySpider[0].question, '为什么小指总是按不响？')

    const searched = store2.listQa({ query: '拇指' })
    assert.equal(searched.length, 1)
    assert.equal(searched[0].id, qa1.id)

    const deleted = store2.deleteQa(qa1.id)
    assert.equal(deleted, true)
    assert.equal(store2.countQa(), 1)

    const cleared = store2.clearQa()
    assert.equal(cleared, 1)
    assert.equal(store2.countQa(), 0)
    store2.close()
  })

  console.log(`AI DB tests: ${passed} passed, 0 failed`)
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
