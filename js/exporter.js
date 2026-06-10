const PIVOT_MAP = {
  Center: { alignment: 'SpriteAlignment.Center', pivot: [0.5, 0.5] },
  TopLeft: { alignment: 'SpriteAlignment.TopLeft', pivot: [0, 1] },
  Top: { alignment: 'SpriteAlignment.TopCenter', pivot: [0.5, 1] },
  TopRight: { alignment: 'SpriteAlignment.TopRight', pivot: [1, 1] },
  Left: { alignment: 'SpriteAlignment.LeftCenter', pivot: [0, 0.5] },
  Right: { alignment: 'SpriteAlignment.RightCenter', pivot: [1, 0.5] },
  BottomLeft: { alignment: 'SpriteAlignment.BottomLeft', pivot: [0, 0] },
  Bottom: { alignment: 'SpriteAlignment.BottomCenter', pivot: [0.5, 0] },
  BottomRight: { alignment: 'SpriteAlignment.BottomRight', pivot: [1, 0] }
};

export function toUnityRect(rect, imageHeight) {
  return {
    x: rect.x,
    y: imageHeight - rect.y - rect.h,
    width: rect.w,
    height: rect.h
  };
}

export function buildJsonExport(rects, imageWidth, imageHeight, textureName) {
  return {
    texture: { name: textureName, width: imageWidth, height: imageHeight },
    sprites: rects.map((r) => ({
      name: r.name,
      unityRect: toUnityRect(r, imageHeight),
      topLeftRect: { x: r.x, y: r.y, w: r.w, h: r.h }
    }))
  };
}

function escapeCSharpString(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildUnityEditorScript(rects, imageWidth, imageHeight, textureName, opts = {}) {
  const pixelsPerUnit = opts.pixelsPerUnit ?? 100;
  const pivotKey = opts.pivot ?? 'Center';
  const pivot = PIVOT_MAP[pivotKey] ?? PIVOT_MAP.Center;
  const [px, py] = pivot.pivot;

  const sliceLines = rects.map((r) => {
    const u = toUnityRect(r, imageHeight);
    return `        new SliceData("${escapeCSharpString(r.name)}", new Rect(${u.x}f, ${u.y}f, ${u.width}f, ${u.height}f)),`;
  }).join('\n');

  return `// Sprite Slicer 자동 생성 스크립트
// 대상 텍스처: ${textureName} (${imageWidth}x${imageHeight})
//
// 사용법:
// 1. 이 파일을 프로젝트의 Assets/Editor/ 폴더에 넣습니다.
// 2. Project 창에서 대상 텍스처(${textureName})를 선택합니다.
// 3. 메뉴에서 Tools/Sprite Slicer/Apply Slices 를 실행합니다.
//
// 요구사항: Unity 2021.2 이상, 2D Sprite 패키지(com.unity.2d.sprite)

using System.Linq;
using UnityEditor;
using UnityEditor.U2D.Sprites;
using UnityEngine;

public static class SpriteSlicerApplySlices
{
    private struct SliceData
    {
        public readonly string Name;
        public readonly Rect Rect;

        public SliceData(string name, Rect rect)
        {
            Name = name;
            Rect = rect;
        }
    }

    private const string TextureName = "${escapeCSharpString(textureName)}";
    private const float PixelsPerUnit = ${pixelsPerUnit}f;
    private const SpriteAlignment Alignment = ${pivot.alignment};
    private static readonly Vector2 Pivot = new Vector2(${px}f, ${py}f);

    private static readonly SliceData[] Slices =
    {
${sliceLines}
    };

    [MenuItem("Tools/Sprite Slicer/Apply Slices")]
    private static void Apply()
    {
        var texture = Selection.activeObject as Texture2D;
        if (texture == null)
        {
            EditorUtility.DisplayDialog("Sprite Slicer",
                "Project 창에서 대상 텍스처를 먼저 선택하세요.", "확인");
            return;
        }

        if (texture.name != TextureName)
        {
            Debug.LogWarning($"Sprite Slicer: 선택된 텍스처({texture.name})가 스크립트 대상({TextureName})과 다릅니다. 계속 진행합니다.");
        }

        var path = AssetDatabase.GetAssetPath(texture);
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (importer == null)
        {
            EditorUtility.DisplayDialog("Sprite Slicer",
                "TextureImporter를 가져올 수 없습니다.", "확인");
            return;
        }

        importer.textureType = TextureImporterType.Sprite;
        importer.spriteImportMode = SpriteImportMode.Multiple;
        importer.spritePixelsPerUnit = PixelsPerUnit;

        var factory = new SpriteDataProviderFactories();
        factory.Init();
        var dataProvider = factory.GetSpriteEditorDataProvider(importer);
        dataProvider.InitSpriteEditorDataProvider();

        var spriteRects = Slices.Select(slice => new SpriteRect
        {
            name = slice.Name,
            rect = slice.Rect,
            alignment = Alignment,
            pivot = Pivot,
            spriteID = GUID.Generate()
        }).ToArray();

        dataProvider.SetSpriteRects(spriteRects);

        var nameFileIdProvider = dataProvider.GetDataProvider<ISpriteNameFileIdDataProvider>();
        if (nameFileIdProvider != null)
        {
            var pairs = spriteRects
                .Select(r => new SpriteNameFileIdPair(r.name, r.spriteID))
                .ToList();
            nameFileIdProvider.SetNameFileIdPairs(pairs);
        }

        dataProvider.Apply();
        importer.SaveAndReimport();

        Debug.Log($"Sprite Slicer: {spriteRects.Length}개 슬라이스를 적용했습니다. ({path})");
    }
}
`;
}

export function buildNineSliceJson(border, imageWidth, imageHeight, textureName, opts = {}) {
  const pixelsPerUnit = opts.pixelsPerUnit ?? 100;
  const ppuMultiplier = opts.ppuMultiplier ?? 1;
  const canvasRefPPU = opts.canvasRefPPU ?? 100;
  const sourceTexture = opts.sourceTexture;

  return {
    texture: { name: textureName, width: imageWidth, height: imageHeight },
    border: {
      left: border.left,
      right: border.right,
      top: border.top,
      bottom: border.bottom
    },
    unityBorder: { x: border.left, y: border.bottom, z: border.right, w: border.top },
    unityImage: {
      pixelsPerUnit,
      pixelsPerUnitMultiplier: ppuMultiplier,
      canvasReferencePPU: canvasRefPPU
    },
    ...(sourceTexture
      ? {
          sourceTexture: {
            originalWidth: sourceTexture.originalWidth,
            originalHeight: sourceTexture.originalHeight,
            scaledWidth: sourceTexture.scaledWidth,
            scaledHeight: sourceTexture.scaledHeight,
            scaleFactor: sourceTexture.scaleFactor
          }
        }
      : {})
  };
}

export function buildNineSliceEditorScript(border, textureName, opts = {}) {
  const pixelsPerUnit = opts.pixelsPerUnit ?? 100;
  const ppuMultiplier = opts.ppuMultiplier ?? 1;
  const sourceTexture = opts.sourceTexture;
  const { left, right, top, bottom } = border;

  const downscaleLine = sourceTexture
    ? `\n// 이 텍스처는 ${sourceTexture.originalWidth}x${sourceTexture.originalHeight} 원본을 1/${sourceTexture.scaleFactor}로 축소한 것입니다. RectTransform은 원본 크기로 두고 Multiplier를 ${ppuMultiplier}로 설정하세요.`
    : '';

  return `// Sprite Slicer 자동 생성 9-슬라이스 스크립트
// 대상 텍스처: ${textureName}
// Border (L/B/R/T): ${left}/${bottom}/${right}/${top}
//
// 사용법:
// 1. 이 파일을 프로젝트의 Assets/Editor/ 폴더에 넣습니다.
// 2. Project 창에서 대상 텍스처(${textureName})를 선택합니다.
// 3. 메뉴에서 Tools/Sprite Slicer/Apply 9-Slice Border 를 실행합니다.
// 4. Image 컴포넌트의 Pixels Per Unit Multiplier를 ${ppuMultiplier}로 설정하세요.${downscaleLine}
//
// 요구사항: Unity 2021.2 이상

using UnityEditor;
using UnityEngine;

public static class SpriteSlicerApplyNineSlice
{
    private const string TextureName = "${escapeCSharpString(textureName)}";
    private const float PixelsPerUnit = ${pixelsPerUnit}f;

    // Unity spriteBorder: (x, y, z, w) = (left, bottom, right, top)
    private static readonly Vector4 Border = new Vector4(${left}f, ${bottom}f, ${right}f, ${top}f);

    [MenuItem("Tools/Sprite Slicer/Apply 9-Slice Border")]
    private static void Apply()
    {
        var texture = Selection.activeObject as Texture2D;
        if (texture == null)
        {
            EditorUtility.DisplayDialog("Sprite Slicer",
                "Project 창에서 대상 텍스처를 먼저 선택하세요.", "확인");
            return;
        }

        if (texture.name != TextureName)
        {
            Debug.LogWarning($"Sprite Slicer: 선택된 텍스처({texture.name})가 스크립트 대상({TextureName})과 다릅니다. 계속 진행합니다.");
        }

        var path = AssetDatabase.GetAssetPath(texture);
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (importer == null)
        {
            EditorUtility.DisplayDialog("Sprite Slicer",
                "TextureImporter를 가져올 수 없습니다.", "확인");
            return;
        }

        importer.textureType = TextureImporterType.Sprite;
        importer.spriteImportMode = SpriteImportMode.Single;
        importer.spritePixelsPerUnit = PixelsPerUnit;
        importer.spriteBorder = Border;
        importer.SaveAndReimport();

        Debug.Log($"Sprite Slicer: 9-슬라이스 보더 (L:{Border.x}, B:{Border.y}, R:{Border.z}, T:{Border.w})를 적용했습니다. ({path})");
    }
}
`;
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadCanvasPng(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob(filename, blob);
        resolve();
      } else {
        reject(new Error('PNG 생성에 실패했습니다.'));
      }
    }, 'image/png');
  });
}

function rectToPngBlob(img, rect) {
  const canvas = document.createElement('canvas');
  canvas.width = rect.w;
  canvas.height = rect.h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 생성에 실패했습니다.'));
    }, 'image/png');
  });
}

export async function downloadSpritePngs(img, rects, textureName) {
  const blobs = [];
  for (const rect of rects) {
    const blob = await rectToPngBlob(img, rect);
    blobs.push({ name: `${rect.name}.png`, blob });
  }

  if (typeof window !== 'undefined' && window.JSZip) {
    const zip = new window.JSZip();
    for (const { name, blob } of blobs) {
      zip.file(name, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(`${textureName}_sprites.zip`, zipBlob);
  } else {
    for (const { name, blob } of blobs) {
      downloadBlob(name, blob);
    }
  }
}
