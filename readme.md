# Nova Guia Personalizada

Página inicial personalizada para navegadores baseados em Chromium (Google Chrome, Microsoft Edge, Brave, Opera, Vivaldi, etc.), com relógio em tempo real, barra de pesquisa, múltiplos layouts (grade e painel), grupos organizáveis e suporte a backup completo.

## Estrutura de Arquivos

Certifique-se de que todos os arquivos estejam organizados na mesma pasta raiz:

```text
NewTab/
├── manifest.json
├── index.html
├── style.css
├── main.js
├── bg.jpg
└── README.md
```


## Como Instalar como Nova Guia Padrão

1. Abra uma nova aba no seu navegador e acesse a página de extensões correspondente:
   - **Google Chrome:** `chrome://extensions`
   - **Microsoft Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
   - **Opera:** `opera://extensions`
2. Ative a chave **Modo do desenvolvedor** (*Developer mode*), geralmente localizada no canto superior direito da tela.
3. Clique no botão **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta `NewTab` onde os arquivos estão salvos.
5. Abra uma nova aba (`Ctrl + T` ou `Cmd + T`). Na primeira abertura, o navegador poderá exibir um aviso perguntando se você deseja manter a alteração feita pela extensão — clique em **Manter**.

## Recursos e Uso

- **Personalizar:** Clique no botão **Personalizar** no canto superior direito para entrar no modo de edição.
- **Organização (Drag & Drop):** No modo de edição, arraste os cards para reordená-los ou movê-los entre grupos diferentes. Clique em um card para editar nome, URL ou grupo.
- **Layouts:** Alterne entre o modo **Grade** e o modo **Painel** (com barra lateral e grupos separados).
- **Papel de Parede:** Escolha uma imagem personalizada do seu computador ou restaure o fundo padrão (`bg.jpg`).
- **Backup (Exportar / Importar):** Exporte todas as suas configurações (links, grupos, layout e papel de parede) para um arquivo `.json` e importe-o quando quiser.

## Migração de Configurações Existentes

> **Importante:** Navegadores isolam o armazenamento local (`localStorage`) de arquivos locais (`file://`), servidores locais (`localhost`) e extensões (`chrome-extension://`).

Se você já configurou seus links ou papel de parede antes de instalar a extensão:
1. Abra a página antiga e clique em **Personalizar** > **Exportar** para baixar seu arquivo `.json`.
2. Abra uma nova aba já com a extensão ativa, clique em **Personalizar** > **Importar** e selecione o arquivo `.json` salvo.