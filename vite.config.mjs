import ts from "typescript";

const ACTION_DECORATOR = "@action(";

// Vite 8 does not lower decorators, and Node 24 cannot parse them.
// TypeScript lowers them here, as it does in the Rollup build.
const lowerDecorators = {
	name: "lower-decorators",
	enforce: "pre",
	transform(code, id) {
		if (!code.includes(ACTION_DECORATOR)) {
			return null;
		}
		const output = ts.transpileModule(code, {
			fileName: id,
			compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ES2022, sourceMap: true },
		});
		return { code: output.outputText, map: output.sourceMapText };
	},
};

export default { plugins: [lowerDecorators], test: { setupFiles: ["src/test-setup.ts"] } };
