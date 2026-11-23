import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
const source = path.resolve('server/platform/visualEditor/dart');
const destination = path.resolve('dist-server/platform/visualEditor/dart');
await mkdir(destination, { recursive: true });
for (const name of ['parser.dart', 'bridge.dart', 'pubspec.yaml', 'pubspec.lock']) {
  await cp(path.join(source, name), path.join(destination, name));
}
