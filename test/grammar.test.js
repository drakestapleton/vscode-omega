'use strict';
// TextMate grammar structural, keyword-coverage, and PCRE2 compatibility tests.
// Ensures syntaxes/omega.tmLanguage.json compiles under PCRE2 (required by GitHub Linguist)
// and covers the full seeded omc keyword inventory plus negative controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const GRAMMAR_PATH = path.join(__dirname, '..', 'syntaxes', 'omega.tmLanguage.json');
const grammar = JSON.parse(fs.readFileSync(GRAMMAR_PATH, 'utf8'));

function collectRegexes(obj, loc = 'root', out = []) {
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => collectRegexes(v, `${loc}[${i}]`, out));
  } else if (obj && typeof obj === 'object') {
    for (const k of ['match', 'begin', 'end', 'while']) {
      if (typeof obj[k] === 'string') out.push({ loc: `${loc}.${k}`, pattern: obj[k] });
    }
    for (const [k, v] of Object.entries(obj)) {
      collectRegexes(v, `${loc}.${k}`, out);
    }
  }
  return out;
}

function collectIncludes(obj, out = []) {
  if (Array.isArray(obj)) {
    obj.forEach((v) => collectIncludes(v, out));
  } else if (obj && typeof obj === 'object') {
    if (typeof obj.include === 'string' && obj.include.startsWith('#')) {
      out.push(obj.include.slice(1));
    }
    for (const v of Object.values(obj)) collectIncludes(v, out);
  }
  return out;
}

function pcre2Available() {
  const r = spawnSync('pcre2test', ['-C'], { encoding: 'utf8' });
  return r.status === 0;
}

function testPcre2Pattern(pattern) {
  const escaped = pattern.replace(/\//g, '\\/');
  const r = spawnSync('pcre2test', ['-q'], { input: `/${escaped}/\n`, encoding: 'utf8' });
  const combined = `${r.stdout || ''}${r.stderr || ''}`;
  return r.status === 0 && !combined.includes('Failed:');
}

test('grammar metadata matches GitHub Linguist and VS Code requirements', () => {
  assert.equal(grammar.name, 'Omega');
  assert.equal(grammar.scopeName, 'source.omega');
  assert.deepEqual(grammar.fileTypes, ['om']);
  assert.ok(Array.isArray(grammar.patterns) && grammar.patterns.length > 0);
  assert.ok(grammar.repository && typeof grammar.repository === 'object');
  for (const ref of collectIncludes(grammar)) {
    assert.ok(Object.prototype.hasOwnProperty.call(grammar.repository, ref), `unresolved #${ref}`);
  }
});

test('all TextMate regexes compile in JavaScript RegExp and PCRE2', (t) => {
  const regexes = collectRegexes(grammar);
  assert.ok(regexes.length >= 25, `expected >= 25 regexes, got ${regexes.length}`);
  for (const { loc, pattern } of regexes) {
    assert.doesNotThrow(() => new RegExp(pattern), `invalid JS regex at ${loc}: ${pattern}`);
  }
  if (!pcre2Available()) {
    if (process.env.OMEGA_REQUIRE_PCRE2 === '1') {
      assert.fail('OMEGA_REQUIRE_PCRE2=1 but pcre2test is not installed');
    }
    t.skip('pcre2test not installed on host');
    return;
  }
  for (const { loc, pattern } of regexes) {
    assert.ok(testPcre2Pattern(pattern), `PCRE2 rejected regex at ${loc}: ${pattern}`);
  }
  // Negative control: an intentionally malformed regex must be rejected by PCRE2.
  assert.equal(testPcre2Pattern('(?<invalid[unclosed'), false, 'negative control must fail PCRE2');
});

test('grammar covers seeded omc types, operators, directives, and host/device builtins', () => {
  const raw = JSON.stringify(grammar);
  const requiredWords = [
    // directives
    'om2', 'ir', 'target', 'usage', 'check',
    // types
    'bool', 'uchar', 'u8', 'ushort', 'u16', 'uint', 'u32', 'ulong', 'u64',
    'byte', 'i8', 'short', 'i16', 'int', 'i32', 'long', 'i64', 'f32', 'f64', 'qty', 'void',
    // operators
    'add', 'sub', 'mul', 'div', 'rem', 'and', 'or', 'xor', 'shl', 'shr',
    'eq', 'ne', 'lt', 'le', 'gt', 'ge', 'neg', 'not', 'rotr', 'rotl',
    'bitcast', 'fsqrt', 'fabs', 'fmin', 'fmax', 'fma', 'sizeof', 'offsetof',
    // control, declarations, contracts
    'fn', 'export', 'to', 'end', 'if', 'else', 'while', 'bound', 'for', 'unroll',
    'break', 'continue', 'ret', 'exit', 'trap', 'global', 'text', 'const', 'struct',
    'layout', 'field', 'abstract', 'holds', 'seal', 'open', 'requires', 'ensures', 'invariant',
    'view', 'edit', 'fresh', 'out', 'inline', 'little', 'big', 'at', 'part', 'new', 'result',
    // newer host and device words
    'enlarge', 'execenv', 'execpure', 'vfioctl', 'vfiomap', 'vfiomapw', 'vfioirq', 'eventfd',
    'cpufence', 'cpurelax', 'kfdctl', 'kfdmap', 'kfdres', 'prlimit', 'cpuset', 'cpuget', 'cpunow',
    'setprio', 'getprio', 'peername', 'sendfd', 'recvfd', 'dit', 'scrub',
  ];
  for (const w of requiredWords) {
    assert.match(raw, new RegExp(`\\b${w}\\b`), `grammar missing omc keyword: ${w}`);
  }
});

test('profile directive matches target lines without hijacking variable assignments', () => {
  const rx = new RegExp(grammar.repository.profile.match);
  assert.ok(rx.test('om2'));
  assert.ok(rx.test('om2 diag release'));
  assert.ok(rx.test('target a64macos'));
  assert.ok(rx.test('target x86efi'));
  assert.ok(rx.test('usage'));
  assert.equal(rx.test('target = ulong 1'), false);
  assert.equal(rx.test('target x'), false);
});

test('note comment rule matches comments but not identifiers starting with note', () => {
  const rx = new RegExp(grammar.repository.comment.match);
  assert.ok(rx.test('note hello world'));
  assert.ok(rx.test('  note'));
  assert.ok(rx.test('note(x) y'));
  assert.equal(rx.test('notes = int 2'), false);
  assert.equal(rx.test('noted = add notes int 1'), false);
});
