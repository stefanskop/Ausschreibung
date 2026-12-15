import { describe, expect, it } from 'vitest';
import { parseXml } from '../src/xml/tree';

describe('parseXml (streamend)', () => {
  it('liefert lokale Namen, Namespace, gemischten Inhalt und CDATA', () => {
    const x = parseXml('﻿<?xml version="1.0"?><on:onlv xmlns:on="urn:x" xmlns:xsi="urn:xsi" xsi:schemaLocation="a" ver="1">\n  <on:p>Text <on:b>fett</on:b> &amp; mehr</on:p>\n  <on:nr>\n  01\n</on:nr><on:c><![CDATA[<roh>]]></on:c></on:onlv>');
    expect(x.namespace).toBe('urn:x');
    expect(x.rootDeclarations).toEqual({ 'xmlns:on': 'urn:x', 'xmlns:xsi': 'urn:xsi', 'xsi:schemaLocation': 'a', ver: '1' });
    expect(x.root.attrs).toEqual({ ver: '1' });
    expect(x.root.children).toEqual([
      { name: 'p', attrs: {}, children: ['Text ', { name: 'b', attrs: {}, children: ['fett'] }, ' & mehr'] },
      { name: 'nr', attrs: {}, children: ['\n  01\n'] },
      { name: 'c', attrs: {}, children: ['<roh>'] },
    ]);
  });
  it('meldet ungültiges XML', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/Ungültiges XML/);
  });
});
