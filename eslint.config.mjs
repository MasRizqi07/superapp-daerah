import tseslint from 'typescript-eslint'
export default tseslint.config(
 {ignores:['**/.next/**','**/dist/**','**/.turbo/**','**/next-env.d.ts']},
 ...tseslint.configs.recommended
)
