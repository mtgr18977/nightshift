# Como contribuir

## Changelog em toda mudança

Todo pull request que muda o jogo (web ou nativo), a página pública (`docs/`) ou o processo do repositório entra com uma entrada no [CHANGELOG.md](CHANGELOG.md), em português, no mesmo PR.

- Mudança que ainda não tem versão vai em `## [Não lançado]`.
- Ao fechar uma versão, a seção vira `## [x.y.z] - AAAA-MM-DD` e ganha o link no fim do arquivo.
- Subseções: `### Adicionado`, `### Alterado`, `### Corrigido`, `### Removido`.
- Frases curtas, com o que mudou para quem joga. Números quando houver.

A aba **Changelog** da página de lançamento (`docs/lancamento/`) lê o `CHANGELOG.md` do `main` direto do GitHub. Não precisa copiar nada para a página: depois do merge, a aba já mostra a entrada nova.

A checagem **Changelog** (`.github/workflows/changelog.yml`) falha quando um PR não mexe no `CHANGELOG.md`. A única exceção são PRs que só publicam posts do diário.

## Diário

Os posts ficam em `docs/lancamento/diario/`, um arquivo por post:

1. Criar `docs/lancamento/diario/AAAA-MM-DD-titulo-curto.md`. A primeira linha é `# Título do post`; o resto é o texto em Markdown (parágrafos, listas, **negrito**, *itálico*, `código`, links e imagens).
2. Imagens do post vão na mesma pasta e são citadas só pelo nome: `![legenda](2026-12-10-arena.png)`.
3. Acrescentar o nome do arquivo em `docs/lancamento/diario/posts.json`.

A data mostrada vem do nome do arquivo, e a aba lista os posts do mais novo para o mais antigo.
