import { createHash, timingSafeEqual } from 'node:crypto';
import { visionModelOutputSchema } from './contracts.js';
import type { VisionImageAsset, VisionModelOutput } from './contracts.js';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_DIMENSION = 20_000;

function matchesMimeSignature(asset: VisionImageAsset): boolean {
  const bytes = asset.bytes;
  if (asset.mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (asset.mimeType === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  return (
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  );
}

export interface VisionInferenceAdapter {
  infer(asset: Readonly<VisionImageAsset>): Promise<unknown>;
}

export class VerifiedVisionRuntime {
  public constructor(private readonly adapter: VisionInferenceAdapter) {}

  public async analyze(
    asset: VisionImageAsset,
    expectedModelVersionId: string,
  ): Promise<VisionModelOutput> {
    if (
      asset.bytes.byteLength < 1 ||
      asset.bytes.byteLength > MAX_IMAGE_BYTES ||
      !Number.isInteger(asset.width) ||
      !Number.isInteger(asset.height) ||
      asset.width < 1 ||
      asset.height < 1 ||
      asset.width > MAX_DIMENSION ||
      asset.height > MAX_DIMENSION ||
      !/^[a-f0-9]{64}$/.test(asset.expectedSha256)
    ) {
      throw new Error('Image asset metadata is invalid or outside runtime limits');
    }
    if (!matchesMimeSignature(asset)) {
      throw new Error('Image bytes do not match the declared MIME type');
    }
    const actual = Buffer.from(createHash('sha256').update(asset.bytes).digest('hex'));
    const expected = Buffer.from(asset.expectedSha256);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new Error('Image integrity verification failed');
    }
    const output = visionModelOutputSchema.parse(await this.adapter.infer(asset));
    if (output.image.imageId !== asset.imageId) {
      throw new Error('Vision output image identity does not match the input');
    }
    if (output.modelVersionId !== expectedModelVersionId) {
      throw new Error('Vision output model version does not match the deployment');
    }
    return output;
  }
}
