# Ferramentas PDF — levantamento de funcionalidades e requisitos

Decisões (2026-11-04):
- Backend em **Quarkus + Quinoa**, distribuído como **imagem Docker para servidor**.
- **Frontend primeiro**: o que o browser faz bem corre localmente (o ficheiro não viaja); o backend serve só para o que exige ferramentas nativas.
- A assinatura digital com **Cartão de Cidadão** fica para uma fase posterior. Exige o backend a correr na máquina com o leitor de cartões.

Legenda: ✅ feito · 🟢 fácil · 🟡 média · 🔴 difícil · 🖥 precisa de backend

## Fase 1 — Organizar e assinar ✅

| Funcionalidade | Estado |
|---|---|
| Juntar vários PDFs e imagens (arrastar ficheiros, inclusive para uma posição exata) | ✅ |
| Reordenar páginas (arrastar, seleção múltipla com Ctrl/Shift) | ✅ |
| Rodar, apagar e duplicar páginas | ✅ |
| Inserir página em branco (tamanho da página vizinha) | ✅ |
| Dividir / extrair: seleção, intervalos ("1-3, 5, 8-"), a cada N páginas, uma por ficheiro (ZIP) | ✅ |
| Imagens → PDF (A4, respeita a orientação EXIF das fotografias) | ✅ |
| Inverter ordem; intercalar frentes e versos | ✅ |
| Desfazer / refazer (Ctrl+Z / Ctrl+Shift+Z) | ✅ |
| Assinatura com tinta realista, exportação normal ou "digitalizada" | ✅ |
| Rubricar todas as páginas (com variação natural em cada uma) | ✅ |
| A assinatura acompanha a página quando esta é rodada | ✅ |

## Fase 2 — Editar e preencher

| Funcionalidade | Notas | |
|---|---|---|
| Texto livre (nome, NIF, morada), com opção de letra manuscrita | | 🟡 |
| Data automática (vários formatos) | | 🟢 |
| Visto ✓, cruz ✗ e círculo | | 🟢 |
| Preencher formulários AcroForm + achatar | pdf-lib | 🟡 |
| Números de página | | 🟢 |
| Marca d'água (texto/imagem) | | 🟢 |
| Corretor branco | Só esconde: avisar o utilizador | 🟢 |
| Rasura segura (remove mesmo o conteúdo) | Converte em imagem as páginas afetadas | 🟡 |
| Recortar margens, ajustar tudo a A4 | | 🟡 |
| Carimbos ("Pago", "Recebido", imagem própria) | | 🟢 |
| Comprimir | Ghostscript + qpdf | 🟡 🖥 |

## Fase 3 — Converter e otimizar

| Funcionalidade | Notas | |
|---|---|---|
| PDF → imagens (PNG/JPG, ZIP) | browser | 🟢 |
| Escala de cinzentos | browser ou Ghostscript | 🟡 |
| Fotografias do telemóvel → "digitalização" (perspetiva, realce) | | 🔴 |
| Proteger / remover palavra-passe, permissões | PDFBox | 🟡 🖥 |
| Ver e limpar metadados | | 🟢 |
| OCR (português) | OCRmyPDF / Tesseract | 🔴 🖥 |
| Word/Excel/PowerPoint → PDF | JODConverter + LibreOffice | 🟡 🖥 |
| PDF → Word | LibreOffice; qualidade fraca, só PDFs simples | 🔴 🖥 |
| PDF/A, reparar PDFs | Ghostscript / qpdf / veraPDF | 🟡 🖥 |
| Várias páginas por folha / livreto | | 🟡 |
| Comparar dois PDFs | | 🔴 |

## Fase posterior

- Assinatura digital qualificada com Cartão de Cidadão (EU DSS, PAdES + PKCS#11 do middleware pteid). Só funciona com o backend local.

## Fora de âmbito

- Editar o texto já existente no PDF (alternativa: corretor branco + texto livre).
- Chave Móvel Digital (exige registo de entidade junto da AMA).

## Requisitos não funcionais

1. Ferramentas no browser: os ficheiros não saem do computador. Ferramentas 🖥: o ficheiro vai ao servidor, é processado em memória/temporário e apagado no fim; a interface tem de o indicar.
2. Linux e Windows, nas versões atuais de Firefox, Chrome e Edge.
3. O PDF continua vetorial sempre que possível. A conversão em imagem só acontece com aviso (rasura, digitalizado, compressão agressiva).
4. Aguentar PDFs de 300 páginas ou 100 MB: pdf.js em Web Worker, miniaturas geradas quando ficam visíveis, renderização com concorrência limitada.
5. O original nunca é alterado; exporta-se sempre uma cópia.
6. Interface em português, arrastar e largar, atalhos de teclado, modo escuro, erros claros.
7. Assinaturas e preferências guardadas no browser (localStorage), com export/import de backup (por fazer).
8. Docker: uma única imagem com todas as ferramentas nativas incluídas; limite de upload configurável (200 MB por omissão).
