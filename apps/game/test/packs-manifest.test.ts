import { describe, expect, it } from 'vitest';
import { PACK_MAX_BYTES, checkPackBytes } from '../src/packs/manifest';
import { parseManifest } from '../src/packs';
import type { PackEntry } from '../src/packs/manifest';
import { sha256Hex } from '../src/packs/sha256';
import shipped from '../../../packs/manifest.json' with { type: 'json' };

const bytes = Uint8Array.from('part catalogue text\n', (ch) => ch.charCodeAt(0));
const entry: PackEntry = { name: 'quadruped', kind: 'parts', file: 'quadruped-v1.txt', bytes: bytes.length, sha256: sha256Hex(bytes), provides: {} };
const { provides: _none, ...bare } = entry;
const manifestOf = (...packs: unknown[]): unknown => ({ format: 2, packs });

describe('pack manifest', () => {
  it('a well-formed manifest is read as it stands', () => {
    const second = { ...bare, name: 'interface', kind: 'interface', file: 'interface-v1.txt' };
    const third = { ...bare, name: 'temperate', kind: 'scene', file: 'scene-temperate-v1.txt' };
    expect(parseManifest(manifestOf(entry, second, third))).toEqual({ format: 2, packs: [entry, second, third] });
    expect(parseManifest(manifestOf())).toEqual({ format: 2, packs: [] });
    expect(parseManifest(manifestOf({ ...entry, bytes: 1 })).packs[0]!.bytes).toBe(1);
    expect(parseManifest(manifestOf({ ...entry, bytes: PACK_MAX_BYTES })).packs[0]!.bytes).toBe(15_728_640);
  });

  it('the manifest on this branch is well formed', () => {
    expect(() => parseManifest(shipped)).not.toThrow();
  });

  it('a manifest with a repeated name, a bad hash or a pack over 15 MB is refused', () => {
    expect(() => parseManifest(manifestOf(entry, { ...entry, file: 'other.txt' }))).toThrow(/repeated name quadruped/);
    expect(() => parseManifest(manifestOf({ ...entry, sha256: entry.sha256.slice(1) }))).toThrow(/hash/);
    expect(() => parseManifest(manifestOf({ ...entry, sha256: entry.sha256.toUpperCase() }))).toThrow(/hash/);
    expect(() => parseManifest(manifestOf({ ...entry, sha256: 'g' + entry.sha256.slice(1) }))).toThrow(/hash/);
    expect(() => parseManifest(manifestOf({ ...entry, bytes: PACK_MAX_BYTES + 1 }))).toThrow(/size/);
    expect(() => parseManifest(manifestOf({ ...entry, bytes: 0 }))).toThrow(/size/);
    expect(() => parseManifest(manifestOf({ ...entry, bytes: 10.5 }))).toThrow(/size/);
  });

  it('an unknown format or a malformed entry is refused', () => {
    expect(() => parseManifest({ format: 3, packs: [] })).toThrow(/unknown format/);
    expect(() => parseManifest({ packs: [] })).toThrow(/unknown format/);
    expect(() => parseManifest(null)).toThrow(/unknown format/);
    expect(() => parseManifest({ format: 2 })).toThrow(/packs/);
    expect(() => parseManifest(manifestOf('quadruped'))).toThrow(/pack 0/);
    expect(() => parseManifest(manifestOf({ ...entry, name: '' }))).toThrow(/name/);
    expect(() => parseManifest(manifestOf({ ...entry, kind: 'sounds' }))).toThrow(/kind/);
  });

  it('format 1, which did not say what a pack provides, is refused in words that say what to do', () => {
    const before = { format: 1, packs: [bare] };
    expect(() => parseManifest(before)).toThrow('pack manifest: format 1 is no longer read: it does not say what each pack provides. Rebuild the manifest with tools/build-packs.mjs');
    expect(() => parseManifest({ format: 1, packs: [] })).toThrow(/format 1 is no longer read/);
    // The same packs under format 2 are refused for what they lack, by name.
    expect(() => parseManifest({ ...before, format: 2 })).toThrow('pack manifest: parts pack quadruped does not say what it provides');
  });

  it('a parts pack says what it provides, in the words that are read, and no other pack does', () => {
    const provides = {
      shared: true, species: ['wolf', 'ant'],
      families: [{ family: 'quadruped', tier: 'large', fallback: true, scaffolds: ['sturdy'], slots: { head: ['h0', 'h1'], torso: ['fallback'] } }, { family: 'growth', tier: 'small' }],
    };
    expect(parseManifest(manifestOf({ ...entry, provides })).packs[0]!.provides).toEqual(provides);
    expect(parseManifest(manifestOf({ ...entry, provides: {} })).packs[0]!.provides).toEqual({});
    const refused = (said: unknown): void => { expect(() => parseManifest(manifestOf({ ...entry, provides: said })), JSON.stringify(said)).toThrow(/pack quadruped (does not say what it provides in words that are read|provides a family that is not read)/); };
    for (const said of [null, [], 'all', { shared: false }, { shared: 1 }, { species: 'wolf' }, { species: [''] }, { species: ['wolf', 'wolf'] }, { species: [7] }, { families: {} }, { growth: ['tree'] }]) refused(said);
    for (const family of [null, 'quadruped', {}, { family: 'quadruped' }, { tier: 'large' }, { family: '', tier: 'large' }, { family: 'q', tier: 'large', fallback: false },
      { family: 'q', tier: 'large', scaffolds: 'a' }, { family: 'q', tier: 'large', scaffolds: ['a', 'a'] }, { family: 'q', tier: 'large', slots: [] }, { family: 'q', tier: 'large', slots: { head: [] } },
      { family: 'q', tier: 'large', slots: { head: 'h0' } }, { family: 'q', tier: 'large', slots: { head: ['h0', 'h0'] } }, { family: 'q', tier: 'large', kinds: ['h0'] }]) refused({ families: [family] });
    expect(() => parseManifest(manifestOf({ ...bare, kind: 'scene', provides: {} }))).toThrow('pack manifest: pack quadruped says what it provides and is no parts pack');
    expect(() => parseManifest(manifestOf({ ...bare, kind: 'interface', provides: { shared: true } }))).toThrow(/is no parts pack/);
  });

  it('a pack file is a plain file name, never a path', () => {
    for (const file of ['../quadruped-v1.txt', 'sub/quadruped-v1.txt', '/quadruped-v1.txt', '.hidden', '', 'a\\b.txt', 'a b.txt']) {
      expect(() => parseManifest(manifestOf({ ...entry, file })), file).toThrow(/file/);
    }
  });

  it('bytes with the listed hash and size pass; one changed byte is wrong-hash; a different length is wrong-size', () => {
    expect(checkPackBytes(entry, bytes)).toEqual({ ok: true });
    const changed = bytes.slice();
    changed[3] = changed[3]! ^ 1;
    expect(checkPackBytes(entry, changed)).toEqual({ ok: false, reason: 'wrong-hash' });
    expect(checkPackBytes(entry, bytes.subarray(1))).toEqual({ ok: false, reason: 'wrong-size' });
    const longer = new Uint8Array(bytes.length + 1);
    longer.set(bytes);
    expect(checkPackBytes(entry, longer)).toEqual({ ok: false, reason: 'wrong-size' });
  });
});
