# Referência de UX: Holyrics e Spresenter

> **Nível de confiança: baixo a médio.** A pesquisa foi feita só com `search_web`, que devolve resumos com links de redirecionamento. Não consegui abrir as páginas originais nem assistir aos vídeos. Os resumos às vezes se contradizem ou usam linguagem hedged ("geralmente", "algo como"). Tudo que aparece abaixo como "confirmado" quer dizer "citado por uma fonte, não verificado na fonte primária". Valide no app real antes de copiar qualquer comportamento.
>
> A busca por "Spresenter" devolveu partes sobre **ProPresenter** (atalhos F1–F5). Não tratar como sendo do Spresenter.

Fontes citadas pela busca (domínios; URLs diretas não obtidas):
- holyrics.com.br (wiki/manual)
- Vídeos do YouTube sobre atalhos do Holyrics
- Scribd (lista de atalhos do Holyrics)
- fxsuite.com.br e vídeos do YouTube (Spresenter)
- renewedvision.com (ProPresenter, apenas comparação)

---

## 1. Busca e autocompletar de Bíblia (Holyrics)

### (a) Citado pelas fontes
- `Ctrl+B` abre a janela de pesquisa bíblica de qualquer tela (YouTube e holyrics.com.br).
- Campo de busca rápida aceita referência abreviada ou nome do livro, seguido de capítulo e versículo. Exemplos: `jo 3 16` e `joao 3.16`, seguidos de Enter (holyrics.com.br).
- Abreviações tradicionais em PT-BR são reconhecidas (`gn`, `ex`, `sl`, `pv`, `is`, `mt`, `jo`, `at`, `rm`, `1co` ou `1 co`, `ap`).
- Faixa `sl 23 1-4` e lista `jo 3 16,18`.
- `Ctrl+F` faz busca por trecho de texto do versículo.
- O resumo menciona sugestões de autocompletar conforme se digita o livro.

### (b) Não confirmado
- Como a lista de sugestões aparece (formato, quantas linhas).
- Se Tab completa o livro, se Enter envia à prévia ou ao vivo, e o que as setas fazem.
- Destaque visual do versículo selecionado.
- Atalhos para ir ao versículo anterior ou seguinte.
- Se dois-pontos é aceito como separador (só ponto e espaço foram citados).

### (c) Recomendação para o Projection Jesus
1. Parser tolerante: separadores `espaço`, `.`, `:` e `,` entre capítulo e versículo equivalem entre si.
2. Livro por prefixo ou abreviação, sem acento, sem diferenciar maiúsculas. Aceitar numerais (`1co`, `1 co`, `1 coríntios`).
3. Faixa `16-18` e lista `16,18` tratadas como seleção múltipla.
4. Lista de sugestões de livros enquanto digita. Tab ou Enter completa o livro. Setas ↑/↓ navegam. Esc fecha.
5. Depois do livro, o resultado mostra a lista de versículos do capítulo com o versículo digitado destacado e rolado para a vista.
6. Enter envia o item selecionado ao destino padrão (prévia ou ao vivo, conforme a configuração do tópico 3). Um atalho global foca o campo (sugestão: `Ctrl+B`, igual ao Holyrics).
7. Marcar na UI como "inferido" o que não foi confirmado e permitir ajuste depois de testar o Holyrics real.

---

## 2. Tela vazia e "despoluir"

### (a) Holyrics (citado, fonte Scribd e resumos)
- `F8`: exibe o plano de fundo/papel de parede padrão.
- `F9`: oculta ou mostra o texto, mantendo só o fundo (imagem ou vídeo).
- `F10`: tela preta (texto e fundo).
- `Shift+F8`: finaliza a apresentação atual e volta ao fundo padrão.
- `Esc`: interrompe a projeção atual.
- Os atalhos podem ser personalizados nas preferências.

**Não confirmado no Holyrics:** o que a saída mostra por padrão quando nada está sendo exibido, se o logo é um item separado, como o operador volta (pelo que se lê, pressionar a mesma tecla alterna), e os modos compactos ou ocultação de painéis da interface do operador.

### (a) Spresenter
- Descrito como software de projeção com camadas, edge blending e macros e atalhos customizáveis (fxsuite.com.br, YouTube).
- **Não confirmado:** atalhos padrão de tela preta, logo ou limpar. O resumo apenas sugeriu `B` e `L` como convenção comum entre programas, o que não vale como evidência do Spresenter.

### (b) Referência ProPresenter (não é Spresenter, só como comparação)
- `F1` limpar tudo, `F2` limpar slide (texto), `F3` limpar mídia, `F4` limpar props, `F5` limpar áudio.

### (c) Recomendação para o Projection Jesus
Quatro estados de saída, independentes, com botões e atalhos:
1. **Ocultar texto** (mantém fundo e vídeo), alterna.
2. **Ocultar fundo** (mostra só o texto sobre preto ou transparente), alterna.
3. **Tela preta** (tudo), alterna.
4. **Limpar tudo** (volta ao estado inicial: fundo padrão ou preto).

Sugestão de teclas, seguindo o Holyrics: `F9` texto, `F10` preto, `F8` fundo padrão, `Esc` limpar.
- Estado vazio padrão: fundo limpo (padrão, ou preto se não houver) sem texto. Logo opcional como item separado.
- Pressionar de novo a mesma tecla volta ao estado anterior. Mostrar um indicador visível de qual estado está ativo.
- Interface do operador: painéis recolhíveis e um modo compacto (foco em busca, prévia e controles de saída). Isto é recomendação própria, sem base em fonte.

---

## 3. Fluxo Prévia → Ao Vivo

### (a) Citado
- No Holyrics o comportamento padrão é um item ir primeiro à **prévia** e depois ao **ao vivo** (holyrics.com.br, resumo).
- Há uma opção de configuração para enviar direto ao vivo, e o resumo menciona clique simples versus duplo clique. O resumo não nomeia a opção com certeza ("algo como…") e admite que pode ser invertido ("ou vice-versa").

### (b) Não confirmado
- Nome exato e local da opção, se a prévia some completamente quando desativada, atalhos exatos de enviar para prévia e ao vivo, e o fluxo equivalente no Spresenter.

### (c) Recomendação para o Projection Jesus
1. Configuração "Usar prévia" (liga/desliga), persistida.
2. **Prévia ligada:** 1 clique ou setas selecionam e mostram na prévia. Duplo clique ou Enter enviam ao vivo. Botão explícito "Ao vivo" na prévia.
3. **Prévia desligada:** 1 clique ou Enter no item vai direto ao vivo. A área de prévia fica oculta e o espaço é recuperado.
4. A busca bíblica (tópico 1) segue a mesma regra: Enter vai ao destino padrão, e Shift+Enter ao destino alternativo.
5. Mostrar sempre, de forma clara, o que está ao vivo agora.
