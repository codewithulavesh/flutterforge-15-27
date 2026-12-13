import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { z } from 'zod';
import { resolveInside } from '../paths.js';
import type { EngineerToolSpec } from '../types.js';
import { writeFilesTool } from './batchFiles.js';
import { dartLiteral } from './startApp.js';

export const reviseMessageTool: EngineerToolSpec = {
  name: 'revise_message',
  description: 'Replace one literal Flutter message and add a regression assertion immediately after an existing widget test line where the message should be visible. Both edits commit together.',
  schema: z.object({
    path: z.string().regex(/^lib\/.+\.dart$/),
    testPath: z.string().regex(/^test\/.+_test\.dart$/),
    original: z.string().min(1),
    replacement: z.string().trim().min(1).max(250),
    after: z.string().trim().min(1),
  }).strict(),
  async invoke(input, context) {
    const read = (file:string) => fs.readFile(resolveInside(context.projectRoot, file), 'utf8');
    const [source, test] = await Promise.all([read(input.path), read(input.testPath)]);
    const literals = ["'"+input.original+"'", dartLiteral(input.original)];
    const matches = literals.filter(literal => source.includes(literal));
    if (matches.length !== 1 || source.split(matches[0]).length !== 2 || input.original === input.replacement) {
      throw new Error('Choose one unique existing string and supply changed wording.');
    }
    const lines = test.split('\n');
    const anchors = lines.flatMap((line,index) => line.trim() === input.after ? [index] : []);
    if (anchors.length !== 1) throw new Error('Copy one exact, unique line from the widget test.');
    const literal = dartLiteral(input.replacement);
    const index = anchors[0];
    const indent = lines[index].match(/^\s*/)?.[0] ?? '';
    const previous = indent+'expect(find.text('+dartLiteral(input.original)+'), findsWidgets);';
    lines.splice(index+1,lines[index+1] === previous ? 1 : 0,indent+'expect(find.text('+literal+'), findsWidgets);');
    const digest = (value:string) => createHash('sha256').update(value).digest('hex');
    return writeFilesTool.invoke({files:[
      {path:input.path, content:source.replace(matches[0],()=>literal), expectedSha256:digest(source)},
      {path:input.testPath, content:lines.join('\n'), expectedSha256:digest(test)},
    ]},context);
  },
};
