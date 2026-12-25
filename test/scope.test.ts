import test from 'node:test'
import assert from 'node:assert/strict'
import { checkAddress, checkScope, parseRule, parseRules } from '../lib/scope.ts'

const ok = (url: string, i: string[], o: string[] = []) => checkScope(url, parseRules(i), parseRules(o)).allowed

test('denies by default', () => {
  assert.equal(ok('https://example.com/', []), false)
  assert.equal(ok('https://evil.com/', ['example.com']), false)
})
test('exact host does not cover lookalikes or subdomains', () => {
  assert.equal(ok('https://example.com/a', ['example.com']), true)
  assert.equal(ok('https://EXAMPLE.com./a', ['example.com']), true)
  for (const u of ['https://a.example.com', 'https://notexample.com', 'https://example.com.evil.com', 'https://example.com@evil.com', 'https://evil.com/example.com', 'https://evil.com#example.com', 'https://evil.com\\@example.com'])
    assert.equal(ok(u, ['example.com']), false, u)
})
test('wildcard covers subdomains only', () => {
  assert.equal(ok('https://a.b.example.com', ['*.example.com']), true)
  assert.equal(ok('https://example.com', ['*.example.com']), false)
  assert.equal(ok('https://badexample.com', ['*.example.com']), false)
})
test('rejects rules that are too broad or malformed', () => {
  for (const r of ['*', '*.com', '*.co.uk', '*.github.io', 'com', 'a b.com', 'ftp://x.com', '*.1.2.3.4', 'x.com:99999', 'user@x.com'])
    assert.throws(() => parseRule(r), Error, r)
})
test('port and scheme', () => {
  assert.equal(ok('https://example.com:8443', ['example.com']), false)
  assert.equal(ok('https://example.com:8443', ['example.com:8443']), true)
  assert.equal(ok('http://example.com', ['https://example.com']), false)
  assert.equal(ok('ftp://example.com', ['example.com']), false)
})
test('exclusions win, whatever the port, case or encoding', () => {
  const i = ['example.com', 'example.com:8443', '*.example.com']
  assert.equal(ok('https://pay.example.com', i, ['pay.example.com']), false)
  assert.equal(ok('https://example.com:8443/', i, ['example.com']), false)
  for (const p of ['/admin', '/admin/x', '/ADMIN', '/%61dmin', '/%2561dmin', '/x/../admin', '/x/%2e%2e/admin', '/x%2f..%2fadmin', '//admin', '/x\\..\\admin'])
    assert.equal(ok('https://example.com' + p, i, ['example.com/admin']), false, p)
  assert.equal(ok('https://example.com/administrator', i, ['example.com/admin']), true)
})
test('in-scope path prefix cannot be escaped', () => {
  assert.equal(ok('https://example.com/app/x', ['example.com/app']), true)
  for (const p of ['/', '/apple', '/app/../x', '/app/%2e%2e/x', '/app/..%2fx', '/app/%252e%252e/x'])
    assert.equal(ok('https://example.com' + p, ['example.com/app']), false, p)
})
test('the control panel is never a target', () => {
  for (const h of ['localhost', '127.0.0.1', '127.1', '[::1]', '0.0.0.0', '2130706433', '[::ffff:127.0.0.1]'])
    assert.equal(ok(`http://${h}:3210/`, ['localhost:3210', '127.0.0.1:3210', '[::1]:3210', '0.0.0.0:3210']), false, h)
})
test('private and metadata addresses', () => {
  for (const a of ['127.0.0.1', '10.1.1.1', '192.168.1.1', '172.20.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1'])
    assert.ok(checkAddress(a, false), a)
  assert.equal(checkAddress('127.0.0.1', true), null)
  assert.equal(checkAddress('8.8.8.8', false), null)
  assert.ok(checkAddress('169.254.169.254', true))
})
