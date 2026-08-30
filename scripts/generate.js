#!/usr/bin/env node
/**
 * SVG Icon Generator for @skalfa/skalfa-icon
 * 
 * Reads all .svg files from the icons/ folder and generates:
 * 1. React component for each SVG (src/icons/[Name].tsx)
 * 2. Registry file mapping icon names to components (src/registry.ts)
 * 3. Index barrel export (src/icons/index.ts)
 * 
 * Usage: node scripts/generate.js
 */

const { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } = require("fs");
const { join, resolve, relative } = require("path");
const { execSync } = require("child_process");

// ─── Config ─────────────────────────────────────────────────────────

const ROOT             = resolve(__dirname, "..");
const ICONS_DIR        = join(ROOT, "icons");
const SIBLING_APP_DIR  = resolve(ROOT, "../skalfa-app/icons");
const CWD_ICONS_DIR    = join(process.cwd(), "icons");

const isLocalProject = process.cwd() !== ROOT && existsSync(CWD_ICONS_DIR);

const TARGET_DIR = isLocalProject 
  ? join(process.cwd(), "icons", ".generated")
  : join(ROOT, "src");

const OUTPUT_DIR   = isLocalProject ? join(TARGET_DIR, "icons") : join(ROOT, "src", "icons");
const REGISTRY_OUT = join(TARGET_DIR, "registry.ts");
const ICONS_INDEX  = join(OUTPUT_DIR, "index.ts");

// ─── Helpers ────────────────────────────────────────────────────────

/** kebab-case / snake_case / slash-categorized → PascalCase  (e.g. "solid/chevron-left" → "SolidChevronLeft") */
function toPascalCase(str) {
  return str
    .split(/[-_\/]/)
    .map(s => s.charAt(0).toUpperCase() + s.slice(1))
    .join("");
}

/** kebab-case / slash-categorized → camelCase  (e.g. "solid/chevron-left" → "solidChevronLeft") */
function toCamelCase(str) {
  const pascal = toPascalCase(str);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/**
 * Normalize SVG viewBox to square (1:1 aspect ratio) while keeping glyphs centered.
 * Handles existing viewBox attributes and SVGs with only width/height.
 */
function normalizeSvgViewBox(svg) {
  const viewBoxRegex = /\bviewBox=["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i;
  const viewBoxMatch = svg.match(viewBoxRegex);

  if (viewBoxMatch) {
    let minX = parseFloat(viewBoxMatch[1]);
    let minY = parseFloat(viewBoxMatch[2]);
    let width = parseFloat(viewBoxMatch[3]);
    let height = parseFloat(viewBoxMatch[4]);

    if (!isNaN(minX) && !isNaN(minY) && !isNaN(width) && !isNaN(height) && width > 0 && height > 0) {
      if (width !== height) {
        const maxDim = Math.max(width, height);
        if (width < height) {
          const diff = (height - width) / 2;
          minX = minX - diff;
          width = maxDim;
        } else {
          const diff = (width - height) / 2;
          minY = minY - diff;
          height = maxDim;
        }
        const roundNum = (n) => Number(n.toFixed(4));
        const newViewBox = `viewBox="${roundNum(minX)} ${roundNum(minY)} ${roundNum(width)} ${roundNum(height)}"`;
        svg = svg.replace(viewBoxMatch[0], newViewBox);
      }
    }
  } else {
    // If no viewBox, derive from width & height if available
    const widthMatch = svg.match(/(?:<svg[^>]*?)\s+width=["']([-\d.]+)px?["']/i);
    const heightMatch = svg.match(/(?:<svg[^>]*?)\s+height=["']([-\d.]+)px?["']/i);

    if (widthMatch && heightMatch) {
      let width = parseFloat(widthMatch[1]);
      let height = parseFloat(heightMatch[1]);
      if (!isNaN(width) && !isNaN(height) && width > 0 && height > 0) {
        let minX = 0;
        let minY = 0;
        const maxDim = Math.max(width, height);
        if (width < height) {
          minX = -(height - width) / 2;
          width = maxDim;
        } else if (height < width) {
          minY = -(width - height) / 2;
          height = maxDim;
        }
        const roundNum = (n) => Number(n.toFixed(4));
        const newViewBoxAttr = ` viewBox="${roundNum(minX)} ${roundNum(minY)} ${roundNum(width)} ${roundNum(height)}"`;
        svg = svg.replace(/<svg\b/i, `<svg${newViewBoxAttr}`);
      }
    }
  }

  return svg;
}

/**
 * Process SVG content:
 * - Normalize viewBox to 1:1 square canvas (centering narrow or wide icons)
 * - Replace hardcoded fill/stroke values with "currentColor"
 * - Replace hardcoded width/height with "1em"
 * - Convert SVG attributes to JSX (e.g. stroke-width → strokeWidth)
 */
function processSvg(raw) {
  let svg = raw.trim();

  // Normalize viewBox to 1:1 square aspect ratio
  svg = normalizeSvgViewBox(svg);

  // If there is no fill="none" and no fill="..." attribute in the SVG, add fill="currentColor" to the root <svg>
  if (!svg.includes('fill="none"') && !svg.includes('fill=')) {
    svg = svg.replace('<svg', '<svg fill="currentColor"');
  }

  // Replace fill="..." (except "none") → fill="currentColor"
  svg = svg.replace(/fill="(?!none")[^"]*"/g, 'fill="currentColor"');

  // Replace stroke="..." (except "none") → stroke="currentColor"
  svg = svg.replace(/stroke="(?!none")[^"]*"/g, 'stroke="currentColor"');

  // Remove hardcoded width/height from root <svg> tag
  svg = svg.replace(/(<svg[^>]*?)\s+width="[^"]*"/i, "$1");
  svg = svg.replace(/(<svg[^>]*?)\s+height="[^"]*"/i, "$1");

  svg = svg.replace(/stroke-width=/g, "strokeWidth=");
  svg = svg.replace(/stroke-linecap=/g, "strokeLinecap=");
  svg = svg.replace(/stroke-linejoin=/g, "strokeLinejoin=");
  svg = svg.replace(/fill-rule=/g, "fillRule=");
  svg = svg.replace(/clip-rule=/g, "clipRule=");
  svg = svg.replace(/clip-path=/g, "clipPath=");
  svg = svg.replace(/stroke-dasharray=/g, "strokeDasharray=");
  svg = svg.replace(/stroke-dashoffset=/g, "strokeDashoffset=");
  svg = svg.replace(/stroke-miterlimit=/g, "strokeMiterlimit=");
  svg = svg.replace(/stroke-opacity=/g, "strokeOpacity=");
  svg = svg.replace(/fill-opacity=/g, "fillOpacity=");
  svg = svg.replace(/\bclass=/g, "className=");

  // Inject {...props} into root <svg> tag (before the closing >)
  svg = svg.replace(/<svg([^>]*)>/, '<svg$1 {...props}>');

  return svg;
}

// ─── Main ──────────────────────────────────────────────────────────

function scanSvgFiles(dir, baseDir = dir) {
  const results = [];
  if (!existsSync(dir)) return results;

  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...scanSvgFiles(fullPath, baseDir));
    } else if (entry.isFile() && entry.name.endsWith(".svg")) {
      const relPath = relative(baseDir, fullPath).replace(/\\/g, "/"); // always use forward slashes for cross-platform matching
      results.push({ relativePath: relPath, absolutePath: fullPath });
    }
  }
  return results;
}

function generate() {
  const isQuiet = process.argv.includes("--quiet");
  // Ensure output directory exists
  if (!existsSync(OUTPUT_DIR)) {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Map to store unique icons by name -> path
  const svgFilesMap = new Map();

  // 1. Read default icons in skalfa-icon/icons
  scanSvgFiles(ICONS_DIR).forEach(file => {
    const iconName = file.relativePath.replace(/\.svg$/, "");
    svgFilesMap.set(iconName, file.absolutePath);
  });

  // 2. Read sibling skalfa-app/icons if it exists
  scanSvgFiles(SIBLING_APP_DIR).forEach(file => {
    const iconName = file.relativePath.replace(/\.svg$/, "");
    svgFilesMap.set(iconName, file.absolutePath); // overrides the default!
  });

  // 3. Read current working directory icons if different and exists
  if (process.cwd() !== ROOT) {
    scanSvgFiles(CWD_ICONS_DIR).forEach(file => {
      const iconName = file.relativePath.replace(/\.svg$/, "");
      svgFilesMap.set(iconName, file.absolutePath); // overrides!
    });
  }

  if (svgFilesMap.size === 0) {
    return;
  }

  const icons = [];

  // Generate React component for each SVG
  for (const [name, path] of svgFilesMap.entries()) {
    const pascal = toPascalCase(name);          // e.g. "ChevronLeft"
    const camel  = toCamelCase(name);           // e.g. "chevronLeft"

    const raw = readFileSync(path, "utf-8");
    const svg = processSvg(raw);

    const component = `// Auto-generated by scripts/generate.ts — DO NOT EDIT
import type { SVGProps } from "react";

export function ${pascal}Icon(props: SVGProps<SVGSVGElement>) {
  return (
    ${svg}
  );
}
`;

    writeFileSync(join(OUTPUT_DIR, `${pascal}.tsx`), component);
    icons.push({ name, pascal, camel });

    if (!isQuiet) {
      console.log(`  ✓ ${name} → ${pascal}Icon`);
    }
  }

  // Generate icons/index.ts (barrel export)
  const barrelLines = icons.map(i => `export { ${i.pascal}Icon } from "./${i.pascal}";`);
  writeFileSync(ICONS_INDEX, `// Auto-generated by scripts/generate.ts — DO NOT EDIT\n${barrelLines.join("\n")}\n`);

  // Generate registry.ts
  const importLines = icons.map(i => `import { ${i.pascal}Icon } from "./icons/${i.pascal}";`);
  const registryEntries = icons.map(i => `  "${i.name}": ${i.pascal}Icon,`);

  const registryContent = `// Auto-generated by scripts/generate.ts — DO NOT EDIT
import type { ComponentType, SVGProps } from "react";

${importLines.join("\n")}

export const iconRegistry = {
${registryEntries.join("\n")}
} as const;

export type IconName = keyof typeof iconRegistry;

export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;
`;

  writeFileSync(REGISTRY_OUT, registryContent);

  // If local project, also write Icon.tsx and index.ts so the folder can serve as a drop-in replacement
  if (isLocalProject) {
    const iconComponentContent = `// Auto-generated by scripts/generate.ts — DO NOT EDIT
import type { SVGProps } from "react";
import { iconRegistry, type IconName } from "./registry";

export interface IconProps extends SVGProps<SVGSVGElement> {
  /** Name of the icon (kebab-case, e.g. "chevron-left") */
  icon: IconName;
  className?: string;
  onClick?: any;
}

export function Icon({ icon, style, ...props }: IconProps) {
  const SvgComponent = iconRegistry[icon];

  if (!SvgComponent) {
    if (typeof window !== "undefined") {
      console.warn(\`[skalfa-icon] Icon "\${icon}" not found in registry\`);
    }
    return null;
  }

  return (
    <SvgComponent
      width="1em"
      height="1em"
      style={{
        display: "inline-block",
        verticalAlign: "-0.125em",
        ...style,
      }}
      {...props}
    />
  );
}
`;

    const indexContent = `// Auto-generated by scripts/generate.ts — DO NOT EDIT
export { Icon } from "./Icon";
export type { IconProps } from "./Icon";
export { iconRegistry } from "./registry";
export type { IconName, IconComponent } from "./registry";
export * from "./icons";
`;

    writeFileSync(join(TARGET_DIR, "Icon.tsx"), iconComponentContent);
    writeFileSync(join(TARGET_DIR, "index.ts"), indexContent);
  }

  if (!isQuiet) {
    console.log(`\n✅ Generated ${icons.length} icons`);
    console.log(`   → ${OUTPUT_DIR}`);
    console.log(`   → ${REGISTRY_OUT}`);
  } else {
    console.log(`✓ Generated ${icons.length} icons`);
  }

  // Only compile package if we are building the skalfa-icon package itself
  if (!isLocalProject) {
    if (!isQuiet) {
      console.log("\nCompiling package...");
    }
    try {
      const tsconfigPath = join(ROOT, "tsconfig.json");
      const tsconfigBuildPath = join(ROOT, "tsconfig.build.json");

      if (!existsSync(tsconfigPath)) {
        writeFileSync(
          tsconfigPath,
          JSON.stringify(
            {
              compilerOptions: {
                target: "ES2021",
                module: "ES2022",
                moduleResolution: "bundler",
                declaration: true,
                sourceMap: true,
                outDir: "./dist",
                rootDir: "./src",
                strict: true,
                esModuleInterop: true,
                types: ["node"],
                skipLibCheck: true,
                forceConsistentCasingInFileNames: true,
                jsx: "react-jsx",
              },
              include: ["./src/**/*"],
            },
            null,
            2
          )
        );
      }

      if (!existsSync(tsconfigBuildPath)) {
        writeFileSync(
          tsconfigBuildPath,
          JSON.stringify(
            {
              extends: "./tsconfig.json",
              compilerOptions: {
                paths: {},
              },
            },
            null,
            2
          )
        );
      }

      const isWin = process.platform === "win32";
      const tscBinName = isWin ? "tsc.cmd" : "tsc";
      const tscBin = join(ROOT, "node_modules", ".bin", tscBinName);
      
      let tscCmd = `"${tscBin}"`;
      if (!existsSync(tscBin)) {
        try {
          execSync("bun --version", { stdio: "ignore" });
          tscCmd = "bun x tsc";
        } catch (e) {
          tscCmd = "npx tsc";
        }
      }
      
      execSync(`${tscCmd} -p tsconfig.build.json`, { cwd: ROOT, stdio: isQuiet ? "ignore" : "inherit" });
      if (!isQuiet) {
        console.log("✓ Package compiled successfully!");
      }
    } catch (err) {
      console.error("⚠ Failed to compile package:", err.message);
    }
  }
}

generate();
