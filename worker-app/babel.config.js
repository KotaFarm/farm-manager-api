module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['expo/internal/babel-preset'],
    // Jest runs CommonJS: turn `import()` (lazy-loaded code, e.g. Supabase) into a require.
    env: { test: { plugins: ['dynamic-import-node'] } },
  };
};
