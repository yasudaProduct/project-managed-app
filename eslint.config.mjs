import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// UI層（app / features / components / hooks）から参照できない層
const UI_LAYER_PATTERN = {
  group: ["@/infrastructures/**", "@/domains/**", "@prisma/client", "@/lib/prisma/**"],
  message: "UI層は Application Service 経由でアクセスしてください (docs/04)",
};
const FEATURES_TO_APP_PATTERN = {
  group: ["@/app/**"],
  message: "features から app は参照できません。app → features → components の一方向です (docs/04)",
};

// src/features の機能の一覧。基本的な機能から順に並べる。
// 各機能は自分より前にある機能だけを参照できる（機能同士の循環を防ぐため）
const FEATURES = [
  "auth", "notification", "system-settings", "user", "phase", "assignee", "milestone", "assignee-gantt",
  "plan-change", "buffer", "import-job", "import-schedule",
  "project-settings", "standing-work", "data-freshness", "progress-review", "task-delay", "evm",
  "task", "gantt", "task-scheduling", "wbs",
];

// features への移行が済んでいない components。移行したら、ここから消す
const UNMIGRATED_COMPONENTS = [];

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "dist/**"
    ]
  },
  // レイヤー境界の機械的強制（docs/04-architecture-principles.md「依存ルールの機械的強制」）
  // docs/plans/p1-layer-violation-remediation.md Stage 7 / PR-7
  {
    files: ["src/domains/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@/applications/**", "@/infrastructures/**", "@/app/**", "@/features/**", "@/components/**", "@/hooks/**", "@/lib/**", "@prisma/client"],
          message: "Domain層は domains/types 以外に依存できません (docs/04)" },
      ]}],
    },
  },
  {
    files: ["src/applications/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@/infrastructures/**", "@/app/**", "@/features/**", "@/components/**", "@/hooks/**", "@prisma/client", "@/lib/prisma/**"],
          message: "Application層は infrastructures/UI/Prisma に依存できません (docs/04)" },
      ]}],
    },
  },
  {
    files: ["src/app/**", "src/components/**", "src/hooks/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [UI_LAYER_PATTERN] }] },
  },
  {
    files: ["src/components/**"],
    ignores: UNMIGRATED_COMPONENTS.map((path) => `src/components/${path}`),
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        UI_LAYER_PATTERN,
        { group: ["@/app/**", "@/features/**"],
          message: "components は業務を知らない汎用UIです。app / features は参照できません (docs/04)" },
      ]}],
    },
  },
  {
    files: ["src/features/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        UI_LAYER_PATTERN,
        FEATURES_TO_APP_PATTERN,
        { group: ["@/features/**"],
          message: "新しい機能は eslint.config.mjs の FEATURES に追加してください (docs/04)" },
      ]}],
    },
  },
  ...FEATURES.map((feature, index) => {
    const laterFeatures = FEATURES.slice(index + 1).map((later) => `@/features/${later}/**`);
    return {
      files: [`src/features/${feature}/**`],
      rules: {
        "no-restricted-imports": ["error", { patterns: [
          UI_LAYER_PATTERN,
          FEATURES_TO_APP_PATTERN,
          ...(laterFeatures.length > 0
            ? [{ group: laterFeatures, message: "FEATURES で後ろにある機能は参照できません (docs/04)" }]
            : []),
        ]}],
      },
    };
  }),
];

export default eslintConfig;
