import { describe, it, expect } from 'vitest';
import { buildMarkdownMessage } from '../../src/dingtalk/message-builder.js';

describe('buildMarkdownMessage', () => {
  it('builds a markdown msg with keyword, project, preview', () => {
    const msg = buildMarkdownMessage({
      keyword: 'Claude',
      cwd: '/Users/me/projects/my-app',
      preview: 'all done, ready for review',
    });
    expect(msg.msgtype).toBe('markdown');
    expect(msg.markdown.title).toBe('【Claude】my-app 提醒');
    expect(msg.markdown.text).toContain('### 【Claude】my-app 提醒');
    expect(msg.markdown.text).toContain('> all done, ready for review');
  });

  it('handles Windows-style cwd', () => {
    const msg = buildMarkdownMessage({
      keyword: 'Claude',
      cwd: 'D:\\work\\some-repo',
      preview: 'x',
    });
    expect(msg.markdown.title).toContain('some-repo');
  });

  it('uses (no preview) placeholder when preview empty', () => {
    const msg = buildMarkdownMessage({
      keyword: 'Claude',
      cwd: '/x/y/z',
      preview: '',
    });
    expect(msg.markdown.title).toBe('【Claude】z 提醒');
    expect(msg.markdown.text).toContain('> (无预览内容)');
  });

  it('preserves custom keyword in BOTH title and body (custom-keyword check needs both)', () => {
    const msg = buildMarkdownMessage({
      keyword: 'MyBot',
      cwd: '/a/b',
      preview: 'hi',
    });
    expect(msg.markdown.title.startsWith('【MyBot】')).toBe(true);
    expect(msg.markdown.text).toContain('【MyBot】');
  });

  it('quotes every line of a multi-line preview so the blockquote stays intact', () => {
    const msg = buildMarkdownMessage({
      keyword: 'Claude',
      cwd: '/x',
      preview: 'line 1\nline 2\nline 3',
    });
    expect(msg.markdown.text).toContain('> line 1\n> line 2\n> line 3');
  });
});
