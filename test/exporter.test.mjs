import assert from 'node:assert/strict';
import {
  toUnityRect,
  buildJsonExport,
  buildUnityEditorScript,
  buildNineSliceJson,
  buildNineSliceEditorScript,
  downloadCanvasPng
} from '../js/exporter.js';

// toUnityRect: 좌상단 원점 -> 좌하단 원점 변환
{
  const r = toUnityRect({ id: 'a', name: 'sprite_0', x: 10, y: 20, w: 30, h: 40 }, 100);
  assert.deepEqual(r, { x: 10, y: 40, width: 30, height: 40 });
}

// 이미지 상단에 붙은 rect
{
  const r = toUnityRect({ id: 'b', name: 'sprite_1', x: 0, y: 0, w: 16, h: 16 }, 64);
  assert.deepEqual(r, { x: 0, y: 48, width: 16, height: 16 });
}

// 이미지 하단에 붙은 rect -> unity y = 0
{
  const r = toUnityRect({ id: 'c', name: 'sprite_2', x: 5, y: 48, w: 8, h: 16 }, 64);
  assert.deepEqual(r, { x: 5, y: 0, width: 8, height: 16 });
}

// 이미지 전체 rect
{
  const r = toUnityRect({ id: 'd', name: 'full', x: 0, y: 0, w: 64, h: 64 }, 64);
  assert.deepEqual(r, { x: 0, y: 0, width: 64, height: 64 });
}

// buildJsonExport 구조 검증
{
  const rects = [
    { id: '1', name: 'sprite_0', x: 0, y: 0, w: 16, h: 16 },
    { id: '2', name: 'sprite_1', x: 16, y: 32, w: 16, h: 32 }
  ];
  const json = buildJsonExport(rects, 128, 64, 'atlas');

  assert.deepEqual(json.texture, { name: 'atlas', width: 128, height: 64 });
  assert.equal(json.sprites.length, 2);

  assert.equal(json.sprites[0].name, 'sprite_0');
  assert.deepEqual(json.sprites[0].unityRect, { x: 0, y: 48, width: 16, height: 16 });
  assert.deepEqual(json.sprites[0].topLeftRect, { x: 0, y: 0, w: 16, h: 16 });

  assert.equal(json.sprites[1].name, 'sprite_1');
  assert.deepEqual(json.sprites[1].unityRect, { x: 16, y: 0, width: 16, height: 32 });
  assert.deepEqual(json.sprites[1].topLeftRect, { x: 16, y: 32, w: 16, h: 32 });

  assert.doesNotThrow(() => JSON.stringify(json));
}

// 빈 rects
{
  const json = buildJsonExport([], 32, 32, 'empty');
  assert.deepEqual(json.sprites, []);
}

// buildUnityEditorScript 스모크 테스트
{
  const rects = [
    { id: '1', name: 'sprite_0', x: 0, y: 0, w: 16, h: 16 },
    { id: '2', name: 'hero "x"', x: 16, y: 16, w: 16, h: 16 }
  ];
  const cs = buildUnityEditorScript(rects, 64, 64, 'atlas', { pixelsPerUnit: 32, pivot: 'BottomLeft' });

  for (const token of [
    'SpriteDataProviderFactories',
    'GetSpriteEditorDataProvider',
    'InitSpriteEditorDataProvider',
    'SetSpriteRects',
    'dataProvider.Apply()',
    'importer.SaveAndReimport()',
    'SpriteImportMode.Multiple',
    'ISpriteNameFileIdDataProvider',
    'Tools/Sprite Slicer/Apply Slices',
    'UnityEditor.U2D.Sprites'
  ]) {
    assert.ok(cs.includes(token), `missing token: ${token}`);
  }

  assert.ok(cs.includes('SpriteAlignment.BottomLeft'));
  assert.ok(cs.includes('new Vector2(0f, 0f)'));
  assert.ok(cs.includes('PixelsPerUnit = 32f'));
  // y=0,h=16,imageHeight=64 -> unity y=48
  assert.ok(cs.includes('new Rect(0f, 48f, 16f, 16f)'));
  // 이름의 따옴표 이스케이프
  assert.ok(cs.includes('new SliceData("hero \\"x\\""'));
}

// 기본 옵션 (pivot 미지정 -> Center, ppu 100)
{
  const cs = buildUnityEditorScript([{ id: '1', name: 's', x: 0, y: 0, w: 8, h: 8 }], 8, 8, 't');
  assert.ok(cs.includes('SpriteAlignment.Center'));
  assert.ok(cs.includes('new Vector2(0.5f, 0.5f)'));
  assert.ok(cs.includes('PixelsPerUnit = 100f'));
}

// buildNineSliceJson 구조 검증
{
  const json = buildNineSliceJson({ left: 4, right: 6, top: 8, bottom: 2 }, 32, 24, 'frame');

  assert.deepEqual(json.texture, { name: 'frame', width: 32, height: 24 });
  assert.deepEqual(json.border, { left: 4, right: 6, top: 8, bottom: 2 });
  // unityBorder: x=left, y=bottom, z=right, w=top
  assert.deepEqual(json.unityBorder, { x: 4, y: 2, z: 6, w: 8 });
  assert.doesNotThrow(() => JSON.stringify(json));
}

// buildNineSliceJson 보더 0
{
  const json = buildNineSliceJson({ left: 0, right: 0, top: 0, bottom: 0 }, 16, 16, 't');
  assert.deepEqual(json.border, { left: 0, right: 0, top: 0, bottom: 0 });
  assert.deepEqual(json.unityBorder, { x: 0, y: 0, z: 0, w: 0 });
}

// buildNineSliceJson opts 생략 시 unityImage 기본값 포함 (회귀)
{
  const json = buildNineSliceJson({ left: 4, right: 6, top: 8, bottom: 2 }, 32, 24, 'frame');
  assert.deepEqual(json.unityImage, {
    pixelsPerUnit: 100,
    pixelsPerUnitMultiplier: 1,
    canvasReferencePPU: 100
  });
  assert.doesNotThrow(() => JSON.stringify(json));
}

// buildNineSliceJson opts 지정 시 unityImage 반영
{
  const json = buildNineSliceJson(
    { left: 4, right: 6, top: 8, bottom: 2 }, 32, 24, 'frame',
    { pixelsPerUnit: 64, ppuMultiplier: 2.5, canvasRefPPU: 200 }
  );
  assert.deepEqual(json.unityImage, {
    pixelsPerUnit: 64,
    pixelsPerUnitMultiplier: 2.5,
    canvasReferencePPU: 200
  });
  // 기존 필드는 그대로 유지
  assert.deepEqual(json.border, { left: 4, right: 6, top: 8, bottom: 2 });
  assert.deepEqual(json.unityBorder, { x: 4, y: 2, z: 6, w: 8 });
}

// buildNineSliceJson opts 일부만 지정 시 나머지는 기본값
{
  const json = buildNineSliceJson(
    { left: 1, right: 1, top: 1, bottom: 1 }, 8, 8, 't',
    { ppuMultiplier: 3 }
  );
  assert.deepEqual(json.unityImage, {
    pixelsPerUnit: 100,
    pixelsPerUnitMultiplier: 3,
    canvasReferencePPU: 100
  });
}

// buildNineSliceEditorScript 토큰 검증
{
  const cs = buildNineSliceEditorScript({ left: 4, right: 6, top: 8, bottom: 2 }, 'frame', { pixelsPerUnit: 32 });

  for (const token of [
    'Tools/Sprite Slicer/Apply 9-Slice Border',
    'SpriteImportMode.Single',
    'importer.spriteBorder = Border',
    'importer.SaveAndReimport()',
    'TextureImporterType.Sprite',
    'using UnityEditor;',
    'using UnityEngine;'
  ]) {
    assert.ok(cs.includes(token), `missing token: ${token}`);
  }

  // Vector4(left, bottom, right, top) 리터럴
  assert.ok(cs.includes('new Vector4(4f, 2f, 6f, 8f)'));
  assert.ok(cs.includes('PixelsPerUnit = 32f'));
  assert.ok(cs.includes('TextureName = "frame"'));
}

// buildNineSliceEditorScript 기본 옵션 (ppu 100) 및 이름 이스케이프
{
  const cs = buildNineSliceEditorScript({ left: 1, right: 1, top: 1, bottom: 1 }, 'ui "panel"');
  assert.ok(cs.includes('PixelsPerUnit = 100f'));
  assert.ok(cs.includes('new Vector4(1f, 1f, 1f, 1f)'));
  assert.ok(cs.includes('TextureName = "ui \\"panel\\""'));
  // ppuMultiplier 생략 시 기본값 1로 사용법 주석 포함
  assert.ok(cs.includes('Image 컴포넌트의 Pixels Per Unit Multiplier를 1로 설정하세요'));
}

// buildNineSliceEditorScript ppuMultiplier 지정 시 사용법 주석 반영
{
  const cs = buildNineSliceEditorScript(
    { left: 4, right: 6, top: 8, bottom: 2 }, 'frame',
    { pixelsPerUnit: 32, ppuMultiplier: 2.5 }
  );
  assert.ok(cs.includes('Image 컴포넌트의 Pixels Per Unit Multiplier를 2.5로 설정하세요'));
  assert.ok(cs.includes('PixelsPerUnit = 32f'));
}

// buildNineSliceJson sourceTexture 미전달 시 키 자체가 없음 (회귀)
{
  const json = buildNineSliceJson({ left: 4, right: 6, top: 8, bottom: 2 }, 32, 24, 'frame');
  assert.ok(!('sourceTexture' in json));
}

// buildNineSliceJson sourceTexture 전달 시 그대로 포함
{
  const json = buildNineSliceJson(
    { left: 8, right: 8, top: 8, bottom: 8 }, 256, 256, 'bg',
    {
      ppuMultiplier: 0.25,
      sourceTexture: {
        originalWidth: 1024,
        originalHeight: 1024,
        scaledWidth: 256,
        scaledHeight: 256,
        scaleFactor: 4
      }
    }
  );
  assert.deepEqual(json.sourceTexture, {
    originalWidth: 1024,
    originalHeight: 1024,
    scaledWidth: 256,
    scaledHeight: 256,
    scaleFactor: 4
  });
  // 기존 필드는 그대로 유지
  assert.deepEqual(json.texture, { name: 'bg', width: 256, height: 256 });
  assert.deepEqual(json.unityBorder, { x: 8, y: 8, z: 8, w: 8 });
  assert.equal(json.unityImage.pixelsPerUnitMultiplier, 0.25);
  assert.doesNotThrow(() => JSON.stringify(json));
}

// buildNineSliceEditorScript sourceTexture 미전달 시 축소 안내 줄 없음 (회귀)
{
  const cs = buildNineSliceEditorScript({ left: 1, right: 1, top: 1, bottom: 1 }, 't');
  assert.ok(!cs.includes('축소한 것입니다'));
}

// buildNineSliceEditorScript sourceTexture 전달 시 축소 안내 줄 포함
{
  const cs = buildNineSliceEditorScript(
    { left: 8, right: 8, top: 8, bottom: 8 }, 'bg',
    {
      ppuMultiplier: 0.25,
      sourceTexture: {
        originalWidth: 1024,
        originalHeight: 1024,
        scaledWidth: 256,
        scaledHeight: 256,
        scaleFactor: 4
      }
    }
  );
  assert.ok(cs.includes(
    '// 이 텍스처는 1024x1024 원본을 1/4로 축소한 것입니다. RectTransform은 원본 크기로 두고 Multiplier를 0.25로 설정하세요.'
  ));
  assert.ok(cs.includes('Image 컴포넌트의 Pixels Per Unit Multiplier를 0.25로 설정하세요'));
  assert.ok(cs.includes('new Vector4(8f, 8f, 8f, 8f)'));
}

// downloadCanvasPng export 스모크 테스트 (DOM 의존이라 node에서는 타입만 확인)
{
  assert.equal(typeof downloadCanvasPng, 'function');
}

console.log('exporter.test.mjs: all tests passed');
