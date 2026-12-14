import type { ToolPageContent } from '../types';

export const toolsAPt: ToolPageContent[] = [
  {
    id: 'organize', slug: 'organizar-pdf', app: 'organize', name: 'Organizar PDF',
    title: 'Organizar PDF online grátis, sem enviar os ficheiros',
    description: 'Organiza PDF no browser: reordena, roda, duplica e apaga páginas, junta ficheiros e exporta um PDF novo. Grátis e sem enviar os ficheiros para servidores.',
    h1: 'Organizar PDF: reordenar, rodar e apagar páginas',
    intro: 'Abre um ou vários PDFs (e imagens) e vê todas as páginas numa grelha. Arrasta para mudar a ordem, roda as que estão tortas, apaga as que sobram e exporta um PDF novo. Os teus ficheiros originais nunca são alterados.',
    steps: [
      'Carrega em «Escolher ficheiros» ou arrasta PDFs e imagens para a zona «Arrasta PDFs ou imagens para aqui».',
      'Clica numa página para a selecionar; usa Ctrl ou Shift para escolher várias. No telemóvel, usa «Selecionar várias».',
      'No grupo «Páginas» da barra de ferramentas, escolhe «Rodar para a direita», «Duplicar», «Apagar», «Inverter» ou «Página em branco».',
      'Para mudar a ordem, arrasta as páginas ou usa «Mover para a esquerda» e «Mover para a direita» (Alt + setas também funciona).',
      'Se te enganares, usa Ctrl+Z para desfazer; o botão «Exportar PDF» gera o documento final.',
    ],
    sections: [
      { h: 'Para que serve', p: [
        'Um PDF raramente chega exatamente como o precisas: a digitalização saiu com uma página ao contrário, o anexo está fora de ordem ou há uma página em branco no fim. Aqui vês miniaturas de todas as páginas e corriges tudo num só sítio, sem instalar nada.',
        'Também funciona como ponto de partida para as outras ferramentas: o que organizares fica disponível para assinar, comprimir, dividir ou numerar antes de exportares.' ] },
      { h: 'Situações comuns', ul: [
        'Juntar o contrato de arrendamento, o comprovativo de rendimentos e o recibo numa única submissão.',
        'Endireitar páginas digitalizadas de lado antes de as enviar para as Finanças ou para a Segurança Social.',
        'Apagar páginas de rosto ou anexos desnecessários antes de partilhar um relatório.',
        'Inverter a ordem de um documento digitalizado ao contrário, ou intercalar frentes e versos digitalizados em separado.' ] },
      { h: 'Ferramentas úteis dentro da grelha', p: [
        'Além de rodar e apagar, há «Encontrar páginas duplicadas» e «Remover páginas em branco», que sugerem candidatas mas pedem sempre a tua confirmação antes de apagar. As páginas com marcações nunca são selecionadas automaticamente.',
        'Também podes dividir ou extrair páginas, recortar margens e ajustar a A4. Cada uma destas ações tem a sua própria página de explicação neste site.' ] },
      { h: 'Privacidade', p: [
        'O processamento acontece no teu browser. Os ficheiros não são enviados para nenhum servidor e, depois de a página carregar, a aplicação continua a funcionar sem ligação. O teu trabalho só fica guardado neste browser se ativares essa opção nas definições.' ] },
      { h: 'Se algo correr mal', ul: [
        'Um PDF protegido por palavra-passe pede-a ao abrir; sem ela não é possível ler as páginas.',
        'Se o ficheiro for muito grande, o browser pode demorar a mostrar as miniaturas: usa «Mostrar mais páginas».',
        'Só são aceites PDFs e imagens; outros formatos são recusados com um aviso.' ] },
    ],
    faq: [
      ['Como mudar a ordem das páginas de um PDF?', 'Abre o PDF, arrasta as miniaturas para a posição pretendida (ou usa os botões de mover) e exporta. O ficheiro original não é modificado.'],
      ['Posso rodar só algumas páginas?', 'Sim. Seleciona as páginas e usa «Rodar para a esquerda» ou «Rodar para a direita». O resto fica como estava.'],
      ['Posso desfazer uma alteração?', 'Sim, com Ctrl+Z (e Ctrl+Shift+Z para refazer) ou com o botão desfazer do cabeçalho.'],
      ['O PDF é enviado para algum servidor?', 'Não. Tudo é feito no teu dispositivo, dentro do browser.'],
      ['Posso misturar imagens e PDFs?', 'Sim. As imagens entram como páginas e podes reordená-las junto com as restantes.'],
      ['Há limite de páginas?', 'Não há um limite fixo; o que conta é a memória do teu dispositivo. Ficheiros muito grandes podem ficar lentos.'],
    ],
    related: ['merge', 'rotate', 'removepages', 'split', 'compress'],
  },
  {
    id: 'sign', slug: 'assinar-pdf', app: 'sign', name: 'Assinar PDF',
    title: 'Assinar PDF online grátis e sem enviar o documento',
    description: 'Assina PDF no browser com a tua assinatura desenhada ou fotografada, acrescenta data, texto e vistos. Grátis e sem enviar o documento para servidores.',
    h1: 'Assinar PDF online com a tua assinatura',
    intro: 'Cria a tua assinatura a partir de uma fotografia em papel ou desenha-a com o rato ou o dedo, coloca-a no sítio certo e exporta o PDF assinado. Podes ainda acrescentar data, texto, vistos e carimbos.',
    steps: [
      'Abre o PDF e passa ao modo «Assinar» no cabeçalho.',
      'No painel «Assinaturas», escolhe «Imagem» para carregar uma fotografia da tua assinatura, ou «Desenhar» para a fazer com o rato, o touchpad ou o dedo.',
      'Arrasta sobre a página para marcar a área da assinatura, ou clica uma vez para a colocar no tamanho predefinido.',
      'Move a assinatura e redimensiona-a com o ponto azul. «Rubricar todas as páginas» repete-a nas restantes.',
      'Se precisares, usa as ferramentas «Data», «Texto», «Visto ✓», «Cruz ✗» ou «Carimbo».',
      'Carrega em «Exportar PDF» e escolhe o formato «Normal» ou «Digitalizado».',
    ],
    sections: [
      { h: 'O que é (e o que não é) esta assinatura', p: [
        'A assinatura é uma imagem colocada na página, equivalente a assinar um papel à mão. É adequada para contratos simples, autorizações, declarações e formulários que apenas pedem uma assinatura visível.',
        'Não é uma assinatura digital qualificada, como a do Cartão de Cidadão ou da Chave Móvel Digital. Se a entidade a quem entregas o documento exigir assinatura qualificada, vai ter de usar o mecanismo próprio dessa entidade.' ] },
      { h: 'Um aspeto natural', p: [
        'Para a tinta parecer caneta verdadeira, podes ajustar a caneta, a pressão, a irregularidade e a inclinação. Se carregares uma fotografia, o fundo do papel é removido automaticamente. «Nova variação» gera outra versão natural da tinta.',
        'Ao exportar, «Normal» mantém o PDF original com texto selecionável; «Digitalizado» simula um documento impresso, assinado e digitalizado, com resolução e tons de cinzento à escolha.' ] },
      { h: 'Exemplos de uso', ul: [
        'Assinar um contrato de arrendamento ou um aditamento sem imprimir.',
        'Rubricar todas as páginas de um contrato de trabalho com «Rubricar todas as páginas».',
        'Preencher a data e o local com as ferramentas «Data» e «Texto».',
        'Marcar caixas de um formulário com «Visto ✓».' ] },
      { h: 'Privacidade das assinaturas', p: [
        'A assinatura e o documento são processados no teu dispositivo. Só ficam guardados neste browser se aceitares a pergunta para guardar a assinatura; podes apagá-la quando quiseres no painel ou nas definições de privacidade.' ] },
      { h: 'Resolução de problemas', ul: [
        'Se a fotografia da assinatura sair com ruído, tira-a com boa luz, sobre papel branco e sem sombras.',
        'Se o rato for difícil de usar, desenha com o dedo no telemóvel ou com uma caneta no tablet.',
        'Se uma assinatura ficar no sítio errado, clica nela e arrasta; Delete remove-a.' ] },
    ],
    faq: [
      ['Como assinar um PDF sem imprimir?', 'Abre o PDF no modo «Assinar», cria a assinatura, coloca-a na página e exporta. Não precisas de imprimir nem de digitalizar.'],
      ['A assinatura tem validade legal?', 'É uma assinatura visual, como a feita em papel. Não substitui uma assinatura digital qualificada; confirma o que a entidade destinatária aceita.'],
      ['Posso assinar com uma fotografia da minha assinatura?', 'Sim. Escolhe «Imagem» e o fundo é removido automaticamente.'],
      ['Posso assinar no telemóvel?', 'Sim, o painel funciona em ecrãs pequenos e podes desenhar com o dedo.'],
      ['A minha assinatura fica guardada?', 'Só se aceitares guardá-la neste browser. Pode ser apagada a qualquer momento.'],
      ['Posso assinar todas as páginas?', 'Sim, usa «Rubricar todas as páginas» para repetir a assinatura em cada uma, com variações naturais.'],
    ],
    related: ['fillform', 'compress', 'merge', 'edittext', 'verifysig'],
  },
  {
    id: 'merge', slug: 'juntar-pdf', app: 'merge', name: 'Juntar PDF',
    title: 'Juntar PDF online grátis, sem instalar nem enviar nada',
    description: 'Junta PDF e imagens num único documento, escolhe a ordem e exporta. Funciona no browser, é grátis e os ficheiros nunca saem do teu dispositivo.',
    h1: 'Juntar PDF: combinar vários ficheiros num só',
    intro: 'Escolhe pelo menos dois PDFs ou imagens, define a ordem e obtém um único PDF. Serve para reunir todos os documentos de um processo numa só submissão, sem programas nem contas.',
    steps: [
      'Abre a ferramenta «Juntar PDFs» e seleciona pelo menos dois PDFs ou imagens.',
      'Confere a lista de ficheiros: usa «Subir» e «Descer» ao lado de cada nome para acertar a ordem.',
      'Entra na grelha de páginas se quiseres apagar, rodar ou reordenar páginas soltas.',
      'Carrega em «Exportar PDF».',
      'Guarda o resultado, que por predefinição se chama «combinado.pdf».',
    ],
    sections: [
      { h: 'Como funciona a junção', p: [
        'As páginas seguem a ordem apresentada, ficheiro a ficheiro. O resultado é um PDF novo; os originais ficam intactos no teu computador ou telemóvel, pelo que podes repetir a operação com outra ordem.',
        'Podes misturar PDFs com fotografias ou digitalizações em imagem. As imagens passam a ser páginas do documento final.' ] },
      { h: 'Casos práticos', ul: [
        'Reunir a declaração, o comprovativo de morada e os recibos antes de os enviar a um senhorio ou a um banco.',
        'Juntar as várias páginas fotografadas de um contrato num único documento.',
        'Preparar o dossiê do IRS com faturas e comprovativos que vieram em ficheiros separados.',
        'Colocar um anexo no fim de um relatório.' ] },
      { h: 'Antes de enviares o resultado', p: [
        'Confirma o tamanho: se o portal onde vais submeter o documento impuser um limite, consulta o valor atual nas regras desse portal e usa a ferramenta Comprimir PDF se for necessário.',
        'Se algum dos ficheiros tiver dados sensíveis, revê-os antes de partilhar o conjunto; juntar documentos não remove nada.' ] },
      { h: 'Privacidade', p: [
        'A junção é feita no teu browser. Nenhum ficheiro é carregado para um servidor e a aplicação continua a funcionar offline depois de carregada.' ] },
      { h: 'Dicas para um resultado limpo', ul: [
        'Dá nomes claros aos ficheiros antes de os escolher: a lista mostra esses nomes e facilita acertar a ordem.',
        'Endireita as páginas digitalizadas de lado antes de exportar, com «Rodar para a direita» na grelha de páginas.',
        'Apaga páginas em branco ou repetidas antes de gerar o PDF final, para o documento ficar mais curto.',
        'Se o resultado ficar pesado por causa de fotografias, comprime-o a seguir com a ferramenta Comprimir PDF.' ] },
      { h: 'Se a junção falhar', ul: [
        'PDFs protegidos por palavra-passe pedem-na ao abrir; sem ela não podem ser incluídos.',
        'Um ficheiro corrompido é recusado com uma mensagem; tenta abri-lo noutro leitor para ver se está válido.',
        'Só são aceites PDFs e imagens.' ] },
    ],
    faq: [
      ['Como juntar PDFs sem instalar programas?', 'Abre a ferramenta, escolhe os ficheiros, acerta a ordem e carrega em «Exportar PDF». Tudo acontece no browser.'],
      ['Posso juntar mais de dois PDFs?', 'Sim. Podes adicionar quantos ficheiros o teu dispositivo conseguir processar.'],
      ['Posso mudar a ordem depois de juntar?', 'Sim, na grelha de páginas arrastas as miniaturas e voltas a exportar.'],
      ['Posso juntar fotografias e PDFs?', 'Sim, imagens e PDFs podem ser combinados no mesmo documento.'],
      ['Os ficheiros originais são alterados?', 'Não. A exportação cria sempre um PDF novo.'],
      ['Os meus documentos são enviados para a internet?', 'Não. Tudo é processado no teu dispositivo.'],
    ],
    related: ['organize', 'compress', 'jpg2pdf', 'split', 'rotate'],
  },
  {
    id: 'compress', slug: 'comprimir-pdf', app: 'compress', name: 'Comprimir PDF',
    title: 'Comprimir PDF grátis para enviar por email, sem upload',
    description: 'Comprime PDF para email ou portais: escolhe a compressão, define um tamanho máximo e vê quanto poupaste. Grátis, no browser e sem enviar o ficheiro.',
    h1: 'Comprimir PDF: reduzir o tamanho para enviar',
    intro: 'Reduz o tamanho de um PDF recomprimindo as imagens (fotografias e digitalizações), que é onde está o peso. O texto fica intacto e podes definir um tamanho máximo. Tudo no teu browser.',
    steps: [
      'Abre o PDF e, na barra de ferramentas, escolhe «Comprimir» (ou abre «Exportar PDF»).',
      'Ativa «Reduzir o tamanho do ficheiro».',
      'Em «Compressão», escolhe «Ligeira — para imprimir (200 dpi)», «Equilibrada — e-mail e portais (150 dpi)» ou «Máxima — só para ler no ecrã (96 dpi)».',
      'Opcionalmente, usa «Preparar para enviar» e define o «Tamanho máximo».',
      'Carrega em «Exportar PDF» e compara os tamanhos na mensagem final.',
    ],
    sections: [
      { h: 'O que a compressão faz', p: [
        'A maior parte do peso de um PDF vem de imagens: fotografias e páginas digitalizadas. A ferramenta recomprime essas imagens com menos resolução. Texto e gráficos vetoriais mantêm-se como estavam, por isso um PDF só de texto quase não encolhe, e a aplicação avisa quando não havia imagens para reduzir.' ] },
      { h: 'Qual o nível a escolher', ul: [
        'Ligeira, para documentos que vais imprimir.',
        'Equilibrada, para anexos de email e portais, o melhor ponto de partida.',
        'Máxima, só se o documento for lido no ecrã e a legibilidade ainda for aceitável.' ] },
      { h: 'Limite de tamanho', p: [
        'Muitos portais e caixas de email recusam anexos grandes. Consulta o limite atual da plataforma que usas e, na opção «Preparar para enviar», escolhe um «Tamanho máximo» ou indica um valor em «Personalizado».',
        'Se não for possível atingir o valor só com imagens, podes ativar «Permitir converter páginas em imagem se necessário»; nesse caso o texto dessas páginas deixa de ser selecionável e a qualidade pode baixar. Se mesmo assim falhar, a aplicação avisa que o tamanho máximo não foi atingido.' ] },
      { h: 'Documentos digitalizados', p: [
        'Para reduzir ainda mais uma digitalização, o formato «Digitalizado» a 150 dpi e em tons de cinzento costuma dar bons resultados. Revê sempre o resultado, sobretudo texto pequeno e assinaturas.' ] },
      { h: 'Boas práticas antes de enviar', ul: [
        'Guarda sempre uma cópia do original: o ficheiro comprimido é novo e a perda de resolução não é reversível.',
        'Abre o PDF comprimido e confirma que os números pequenos, carimbos e assinaturas continuam legíveis.',
        'Se tens vários ficheiros para reduzir, a ferramenta de processamento em lote aplica a receita «Comprimir para email» a todos.' ] },
      { h: 'Privacidade e limitações', p: [
        'A compressão acontece no teu dispositivo e nada é enviado. O resultado depende do conteúdo: não há garantia de uma redução fixa, e a qualidade pode mudar.' ] },
    ],
    faq: [
      ['Como reduzir o tamanho de um PDF para enviar por email?', 'Escolhe «Comprimir», ativa «Reduzir o tamanho do ficheiro» e usa o nível «Equilibrada». Depois exporta e verifica o tamanho.'],
      ['A compressão estraga a qualidade?', 'Pode reduzir a resolução das imagens. Por isso há três níveis; revê o resultado antes de enviar.'],
      ['Porque é que o meu PDF quase não encolheu?', 'Se o PDF tiver sobretudo texto, quase não há imagens para reduzir. A aplicação avisa-te nesse caso.'],
      ['Posso definir um tamanho máximo?', 'Sim, em «Preparar para enviar» escolhe um «Tamanho máximo» ou um valor personalizado em MB.'],
      ['O texto continua selecionável?', 'Sim, exceto se permitires converter páginas em imagem para atingir o limite.'],
      ['O ficheiro vai para algum servidor?', 'Não. A compressão faz-se no browser.'],
    ],
    related: ['batch', 'images', 'merge', 'split', 'ocr'],
  },
  {
    id: 'split', slug: 'dividir-pdf', app: 'split', name: 'Dividir PDF',
    title: 'Dividir PDF em páginas ou ficheiros, grátis e sem upload',
    description: 'Divide PDF por intervalos, de N em N páginas ou uma página por ficheiro, ou extrai só as páginas que precisas. Grátis e sem enviar o ficheiro.',
    h1: 'Dividir PDF e extrair páginas',
    intro: 'Parte um PDF em vários ficheiros ou extrai apenas algumas páginas. Podes indicar intervalos como «1-3, 5, 8-», dividir de N em N páginas ou criar um ficheiro por página.',
    steps: [
      'Abre o PDF e escolhe «Dividir / extrair» no grupo «Páginas».',
      'Se já selecionaste páginas na grelha, usa «Extrair as páginas selecionadas».',
      'Ou escolhe «Por intervalos» e escreve por exemplo «1-3, 5, 8-»; cada parte separada por vírgula gera um ficheiro.',
      'Em alternativa, usa «A cada» N «páginas» ou «Uma página por ficheiro».',
      'Define o «Nome base dos ficheiros», confere a mensagem «Vai gerar N ficheiros» e exporta.',
    ],
    sections: [
      { h: 'Intervalos explicados', p: [
        '«1-3» são as páginas um a três; «5» é só a página cinco; «8-» vai da página oito até ao fim. Se um intervalo ficar fora do documento, a aplicação diz-te qual é e quantas páginas tem o ficheiro.',
        'Com «Juntar tudo num único ficheiro» as partes ficam todas num só PDF, o que é útil para extrair páginas dispersas por ordem.' ] },
      { h: 'Quando usar', ul: [
        'Separar a declaração de IRS do anexo que não queres enviar.',
        'Extrair a página assinada de um contrato.',
        'Cortar um PDF grande em partes mais pequenas para caber num email.',
        'Dar um ficheiro a cada pessoa a partir de um PDF digitalizado com várias folhas.' ] },
      { h: 'Exemplo passo a passo', p: [
        'Tens um PDF de dez páginas e só precisas das páginas 2 a 4 e da 9. Escreve «2-4, 9» em «Por intervalos»: serão gerados dois ficheiros. Se preferires um único PDF com essas quatro páginas, ativa «Juntar tudo num único ficheiro».',
        'Para um relatório de vinte páginas em partes de cinco, usa «A cada» 5 «páginas»: a mensagem indica que vai gerar quatro ficheiros num ZIP.' ] },
      { h: 'Resultado e download', p: [
        'Se o resultado for um único ficheiro, é descarregado como PDF. Se forem vários, chegam num único ZIP, para não teres de aceitar muitos downloads seguidos. Os originais não são alterados.' ] },
      { h: 'Privacidade', p: [
        'A divisão é feita no teu browser, sem enviar páginas para qualquer servidor, e continua a funcionar offline depois de a aplicação carregar.' ] },
      { h: 'Resolução de problemas', ul: [
        'Mensagem de intervalo inválido: confere se usaste vírgulas e números dentro do total de páginas.',
        '«Não há páginas selecionadas»: volta à grelha e seleciona páginas, ou usa «Por intervalos».',
        'PDFs protegidos precisam da palavra-passe para abrir.',
        'Se o ZIP final não abrir com um clique, extrai-o com o gestor de ficheiros do teu sistema antes de anexar os PDFs.' ] },
    ],
    faq: [
      ['Como extrair uma página de um PDF?', 'Seleciona a página na grelha, abre «Dividir / extrair» e escolhe «Extrair as páginas selecionadas».'],
      ['Como dividir um PDF em vários ficheiros?', 'Usa «Por intervalos», «A cada N páginas» ou «Uma página por ficheiro».'],
      ['O que significa «8-»?', 'Da página 8 até à última página do documento.'],
      ['Recebo os ficheiros todos juntos?', 'Quando há mais de um, são entregues num ZIP.'],
      ['O PDF original é modificado?', 'Não, a divisão cria ficheiros novos.'],
      ['Os ficheiros são enviados para a internet?', 'Não. A divisão é feita no teu dispositivo.'],
    ],
    related: ['organize', 'merge', 'removepages', 'compress', 'crop'],
  },
  {
    id: 'redact', slug: 'ocultar-dados-pdf', app: 'redact', name: 'Ocultar dados num PDF',
    title: 'Ocultar dados num PDF de forma segura e sem enviar nada',
    description: 'Oculta NIF, IBAN, moradas ou outros dados num PDF com ocultação segura que remove o conteúdo de verdade. Grátis e no browser, sem enviar o documento.',
    h1: 'Ocultar dados num PDF (ocultação segura)',
    intro: 'Marca as zonas a esconder e exporta. Ao contrário de um retângulo preto desenhado por cima, a ocultação segura converte as páginas em imagem, por isso o texto que estava por baixo desaparece mesmo.',
    steps: [
      'Abre o PDF e passa ao modo «Assinar».',
      'Escolhe a ferramenta «Ocultar» no painel.',
      'Arrasta sobre a página para marcar cada zona a esconder (NIF, IBAN, morada, salário…).',
      'Move ou redimensiona as zonas se for preciso; Delete remove a selecionada.',
      'Abre «Exportar PDF», confirma o aviso de páginas convertidas em imagem e escolhe a resolução.',
      'Abre o ficheiro final e tenta selecionar ou pesquisar o texto escondido para confirmar.',
    ],
    sections: [
      { h: 'Ocultar não é o mesmo que tapar', p: [
        'A ferramenta «Corretor» só esconde visualmente: o que está por baixo continua no PDF e pode ser copiado. Serve para escrever por cima, não para proteger dados. Para informação sensível usa sempre «Ocultar (seguro)».',
        'Muitos PDFs «censurados» com uma caixa preta noutros programas deixam o texto original acessível a quem selecionar ou pesquisar. Aqui, a página é convertida em imagem na exportação.' ] },
      { h: 'O que acontece ao exportar', ul: [
        'Todas as páginas de um documento com zonas ocultadas são convertidas em imagem, por segurança.',
        'O texto dessas páginas deixa de ser selecionável.',
        'O título, autor, assunto, palavras-chave e criador do documento são apagados.',
        'Podes escolher a resolução das páginas ocultadas.' ] },
      { h: 'Exemplos', p: [
        'Antes de enviar uma fatura, um extrato ou uma declaração, esconde o NIF, o IBAN ou a morada que não precisam de ser vistos. Para procurar automaticamente estes dados, usa a ferramenta «Detetar dados pessoais» e revê a lista.' ] },
      { h: 'Como confirmar que ficou mesmo escondido', ul: [
        'Abre o PDF exportado noutro leitor e tenta selecionar o texto na zona ocultada: não deve haver nada para selecionar.',
        'Usa a pesquisa do leitor para procurar o valor que escondeste; não deve devolver resultados.',
        'Verifica também todas as páginas, incluindo cabeçalhos e rodapés onde o mesmo dado pode repetir-se.' ] },
      { h: 'Privacidade e limites', p: [
        'Tudo é feito no teu dispositivo, sem envio de ficheiros, e o documento só fica guardado neste browser se ativares essa opção. Revê sempre o resultado: a aplicação não pode garantir que apanhaste todos os dados sensíveis.' ] },
    ],
    faq: [
      ['Como ocultar o NIF num PDF?', 'Marca a zona com «Ocultar» no modo «Assinar» e exporta. A página é convertida em imagem, removendo o texto por baixo.'],
      ['Um retângulo preto é suficiente?', 'Nem sempre. O texto pode ficar por baixo e ser copiado. A ocultação segura evita isso.'],
      ['Qual a diferença entre «Corretor» e «Ocultar (seguro)»?', 'O corretor só tapa visualmente. «Ocultar (seguro)» remove mesmo o conteúdo ao converter a página em imagem.'],
      ['O texto fica selecionável depois de ocultar?', 'Não. As páginas passam a ser imagens.'],
      ['Posso anular uma ocultação?', 'Antes de exportar sim: seleciona a zona e usa Delete, ou desfaz com Ctrl+Z.'],
      ['O documento é enviado para algum lado?', 'Não, tudo é processado no browser.'],
    ],
    related: ['personaldata', 'idcopy', 'protect', 'images', 'sign'],
  },
];
