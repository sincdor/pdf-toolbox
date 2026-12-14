import type { GuideContent } from '../types';

export const guidesEn: GuideContent[] = [
  {
    id: 'g-sign-phone',
    slug: 'how-to-sign-a-pdf-on-your-phone',
    title: 'How to Sign a PDF on Your Phone Without Installing Apps',
    description: 'Sign a PDF on your phone in a few taps: draw or photograph your signature, place it on the page and export. Free, in the browser, no files uploaded.',
    h1: 'How to sign a PDF on your phone',
    intro: 'You received a contract, a form or a declaration as a PDF and it has to be back in someone’s inbox today. You do not need to print it, sign it with a pen and scan it again, and you do not need to install anything. This guide walks through signing a PDF from a phone browser, step by step, and explains where a simple image signature is enough and where it is not.',
    sections: [
      {
        h: 'What you need before you start',
        p: [
          'A phone with a current browser, the PDF saved somewhere you can reach (downloads, cloud storage or an email attachment you have saved), and either a finger or a stylus. If you prefer a signature that looks exactly like yours, sign a white sheet of paper with a dark pen beforehand and keep it nearby, because you can photograph it.',
          'Everything happens inside the browser tab. The PDF is opened, edited and exported on the phone itself, and nothing is sent to a server, so it is fine to sign documents with personal details.',
        ],
      },
      {
        h: 'Step by step: sign the PDF',
        ol: [
          'Open the Sign PDF tool and choose Choose files (or drop the file into the page). The pages appear as thumbnails.',
          'Switch to the Sign tab at the top. The page you want to sign opens in a larger view; use Zoom in if you need to be precise, or pinch inside the page.',
          'In the Signatures panel, create your signature. Choose Draw and sign with your finger, or choose Image and pick a photo of your signature on paper: the white background is removed automatically. If you only want to test, “Use a sample signature” fills in a placeholder.',
          'Press “Use this signature”, then drag on the page over the signature line to mark the area, or simply tap once to place it at the default size.',
          'Tap the signature to select it. Drag it to move it and use the blue dot to resize it. Delete removes it if you are not happy.',
          'Add the remaining details with the other tools: Text for a name or ID number, Date for today’s date (with an optional place such as the city), Check ✓ or Cross ✗ for boxes, and Stamp for words such as APPROVED.',
          'Press Export PDF, keep the “Normal” format so the original document stays sharp, and download the result. The original file is never modified; you always get a new PDF.',
        ],
      },
      {
        h: 'Making the signature look natural',
        p: [
          'A pasted-in picture can look stiff. The signature panel lets you choose the ink colour, the pen, the pressure, the irregularity of the stroke and the tilt, and “New variation” generates a slightly different version if the first one looks too perfect. If your document needs your initials on every page, select the signature and use “Initial every page”: the mark is repeated at the same position on the other pages, each with its own small variation.',
          'If the document will be printed and filed, the “Scanned” export format gives it the look of a page that was printed, signed and scanned. It converts pages to images, so the text is no longer selectable; use it only when that look matters.',
        ],
      },
      {
        h: 'Filling in forms at the same time',
        p: [
          'Many documents need more than a signature. If the PDF has real fillable fields, the Sign view says so and lets you click a field and type; Tab moves to the next one. If it is a flat PDF, use the Text tool and click where the answer belongs. You can change the style between Handwritten and Typed, adjust the font size, and double-click any text on the page to edit it.',
        ],
      },
      {
        h: 'Is an image signature valid?',
        p: [
          'It depends on who asks. A signature placed with this tool is a visual signature: an image of your handwriting on the page. It is not a qualified electronic signature and it is not a certificate-based digital signature. In many everyday situations, such as returning a signed rental application, a consent form or an internal approval, a visible signature is exactly what the other side expects. Some procedures, particularly with public authorities or notaries, require a qualified signature, such as the one offered by the Portuguese Citizen Card or the Digital Mobile Key.',
          'When in doubt, ask the person or institution asking for the signature what they accept. Do not assume.',
        ],
      },
      {
        h: 'Keep the file size under control',
        p: [
          'Phone photos of a signature can make the exported PDF heavier than the original. If the document has to go by email or through a portal with a size limit, open Export PDF again before downloading and turn on “Reduce file size”. “Balanced — e-mail and portals (150 dpi)” is a sensible default; look at the result before sending it.',
        ],
      },
      {
        h: 'Troubleshooting',
        ul: [
          'The page does not respond when you drag: make sure the Signature tool is selected in the panel and that you have pressed “Use this signature”; the hint at the top tells you what is missing.',
          'The signature photo came out with a grey background: retake it in daylight on plain white paper with a dark pen, and avoid shadows from your hand.',
          'The document asks for a password: you will be prompted for it when you open the file. Without it the file cannot be opened.',
          'The PDF is very large or has dozens of pages: open it on a recent phone and be patient while the thumbnails render, or split out only the pages that need signing first.',
          'You signed the wrong page: select the signature and press Delete, or use Undo in the header; your work is never saved unless you enable that option.',
        ],
      },
      {
        h: 'Privacy in a nutshell',
        p: [
          'The tool runs in your browser. Your PDF and your signature stay on the phone, and the signature is only remembered in that browser if you explicitly choose to save it. After the page has loaded once it keeps working even if your connection drops.',
        ],
      },
    ],
    tools: ['sign', 'fillform', 'compress'],
  },
  {
    id: 'g-merge',
    slug: 'how-to-merge-pdfs-without-installing-anything',
    title: 'How to Merge PDFs Without Installing Anything (Free)',
    description: 'Combine several PDFs and photos into one document in your browser: reorder the pages, remove what you do not need and export. Free and nothing is uploaded.',
    h1: 'How to merge PDFs without installing anything',
    intro: 'A rental application, a visa file or a reimbursement claim often wants everything in a single PDF: the form, a payslip, a bank statement and a couple of photos. You can build that file in your browser without desktop software, without creating an account and without handing your documents to a website. Here is the whole process, with tips for getting the order and the size right.',
    sections: [
      {
        h: 'Before you merge: gather and name your files',
        p: [
          'Put every piece in the same folder and give the files names that sort sensibly, for instance 01-application, 02-payslip, 03-bank-statement. The order you pick them in is not what matters in the end, because you can rearrange pages visually, but clear names make it easy to recognise each document in the thumbnails.',
          'You can mix PDFs and images. Phone photos in JPG or PNG are converted to pages automatically. HEIC photos from an iPhone are supported too.',
        ],
      },
      {
        h: 'Step by step: combine the files',
        ol: [
          'Open the Merge PDF tool. It asks you to select at least two PDFs or images; pages follow the order shown.',
          'Choose the files, or drop them onto the page. If a file is password protected, you will be asked for the password when it opens.',
          'Check the order of the files in the list. Use the “Move up” and “Move down” buttons next to a file name to change it.',
          'Continue to the page grid. Every page is a card. Click to select, Ctrl or Shift to select several, and drag cards to reorder. On a phone, press and hold a card first, or use the Move left and Move right buttons.',
          'Remove pages you do not need: select them and press Delete. A toast with Undo appears in case you made a mistake.',
          'Rotate any page that is sideways with Rotate left or Rotate right.',
          'Press Export PDF, give the file a name (the default is combined.pdf) and download it.',
        ],
      },
      {
        h: 'Getting the page order right',
        p: [
          'The page grid is the best place to fix order problems. Typical cases: a scanned document where the cover sheet ended up last, an annex that belongs in the middle, or double-sided scans where fronts and backs were scanned separately. For that last situation, open Interleave in the Pages group of the toolbar: it takes the first half of the pages as fronts and the second half as backs and alternates them, with an option for when the backs were scanned in reverse order.',
          'If you only want part of a file, you do not need to remove pages one by one. Use Split / extract first, or select the pages you want and export “Selected only”.',
        ],
      },
      {
        h: 'Keeping the result small enough to send',
        p: [
          'Merged files add up quickly, especially with photos. If the final PDF is too big for an email or an upload form, open Export PDF and switch on “Reduce file size”. The three levels are Light for printing, Balanced for email and portals, and Maximum for reading on screen only. Text stays intact and images are recompressed. Alternatively use “Prepare to send”, choose a maximum size and let the tool try to reach it.',
        ],
      },
      {
        h: 'Common mistakes',
        ul: [
          'Merging photos at full camera resolution when only a legible copy is needed. Compress afterwards.',
          'Forgetting that a page contains something private. Look at the thumbnails of every page before exporting, particularly with files you did not create.',
          'Merging a protected PDF and expecting it to stay protected. Exported pages are regular PDF pages, so add a password again with the Protection options if you need one.',
          'Expecting bookmarks and links to be rebuilt automatically. Bookmarks follow their pages, but you may want to review them in the Tools group.',
        ],
      },
      {
        h: 'What happens to the originals',
        p: [
          'Nothing. Your original files are never modified; the export is always a new PDF. If you are not happy with the result, change the order or the pages and export again.',
        ],
      },
      {
        h: 'If something does not work',
        ul: [
          'A file is rejected: only PDFs and images are accepted, so convert other formats first.',
          'A very large PDF makes the page slow: merge in two stages, first the large files by themselves, then the result with the rest.',
          'A photo opens sideways: select it and rotate it before exporting.',
          'Merging more than a dozen big scans on a phone: use a computer if memory runs out, since the browser must hold the pages while it builds the file.',
        ],
      },
      {
        h: 'Why a browser tool is enough',
        p: [
          'Everything is processed on your device, the page works offline after the first visit, and no account is required. That makes it a comfortable choice for sensitive paperwork such as payslips and bank statements, which you probably prefer not to upload to a random converter.',
        ],
      },
    ],
    tools: ['merge', 'organize', 'jpg2pdf'],
  },
  {
    id: 'g-shrink',
    slug: 'reduce-pdf-size-for-email',
    title: 'How to Reduce PDF Size for Email Without Losing Quality',
    description: 'Make a PDF small enough to email or upload: choose a compression level, set a target size, check the result and keep the text sharp. Free, nothing uploaded.',
    h1: 'How to reduce a PDF’s size to send it by email',
    intro: 'Email providers and web forms often refuse attachments above a certain size, and a scanned contract or a PDF full of photos can easily be tens of megabytes. The good news is that most of the weight is usually in a few images, and you can shrink them in your browser while keeping the text perfectly readable. This guide explains what to try first, how to choose a level and how to check the result.',
    sections: [
      {
        h: 'Why PDFs get so big',
        p: [
          'A PDF with text and vector graphics is tiny. Size explodes when pages are pictures: scans, phone photos, screenshots. A single page scanned at 600 dpi in colour can be several megabytes. Compression therefore works by recompressing those images at a lower resolution and quality, not by touching the text.',
          'That also tells you what to expect. A purely textual PDF will barely shrink, while a scan of twenty pages can drop dramatically.',
        ],
      },
      {
        h: 'Step by step: compress a PDF',
        ol: [
          'Open the Compress PDF tool and choose your file. Note its size so you can compare.',
          'In the page grid, remove pages you do not need to send and rotate any page that is sideways. Every page you drop makes the file smaller.',
          'Press Export PDF.',
          'Switch on “Reduce file size”. Under Compression pick a level: “Light — for printing (200 dpi)”, “Balanced — e-mail and portals (150 dpi)” or “Maximum — on-screen reading only (96 dpi)”.',
          'Export and read the message that follows. It shows the size before and after, for example the original size, an arrow, the new size and the percentage saved.',
          'Open the downloaded file and inspect it, especially small print, stamps and signatures, before sending it.',
        ],
      },
      {
        h: 'Which level should you pick?',
        ul: [
          'Light (200 dpi): the document may be printed, or it contains fine detail such as drawings and small tables.',
          'Balanced (150 dpi): the default choice for email and upload portals. Text scans remain readable on screen and on a normal printout.',
          'Maximum (96 dpi): only for reading on a screen. Small print can become fuzzy, so zoom in and test before using it.',
        ],
      },
      {
        h: 'Aiming for a specific size',
        p: [
          'If a form says “maximum 5 MB”, use “Prepare to send” in Export PDF and choose a maximum size, either one of the presets or a custom value in MB. The tool tries progressively stronger settings. If it still cannot reach the limit with images alone, a switch labelled “Allow pages to be converted to images if necessary” lets it go further, at the price that text on those pages stops being selectable. When the limit is not reached, the message tells you so instead of silently exporting something bigger.',
          'Always check the limit of the portal or mailbox you use, because limits change and differ between services.',
        ],
      },
      {
        h: 'Extra tricks for scanned documents',
        p: [
          'If your document is a scan and you still need it smaller, use the “Scanned” format with a resolution of 150 dpi and the Grayscale option. A black and white text page does not need colour, and that alone can halve the size. If you have a whole folder of files to shrink, the Batch processing tool offers a “Compress for email” recipe that applies the same steps to every file and returns a ZIP.',
          'Another option is to export pages as images and send those, but a PDF is usually easier for the recipient.',
          'Whatever you choose, keep the original file untouched. Compression is a one-way trip, so a copy shrunk to 96 dpi cannot be restored to its former sharpness. Save the small version under a new name, such as contract-small.pdf, and keep the full-quality file in case someone later asks for a printable copy.',
        ],
      },
      {
        h: 'When compression does not help',
        ul: [
          'The PDF is mostly text: there is little to recompress, and the tool will say that no images were found to reduce.',
          'The images are already heavily compressed: a second pass offers little gain.',
          'The file is a protected PDF: opening it requires the password, and the exported pages become images.',
          'The result is larger than the original: keep the original and send it another way, for instance by splitting it into two emails.',
        ],
      },
      {
        h: 'Splitting instead of shrinking',
        p: [
          'Sometimes the cleaner solution is to send two smaller files. Use Split / extract to cut the document by ranges such as 1-3, 4-8, every N pages or one page per file. Several results come in a ZIP archive.',
        ],
      },
      {
        h: 'Privacy',
        p: [
          'Online compressors usually require uploading the file, which is a problem for contracts, medical documents or tax papers. Here the compression happens in your browser, on your own device. Nothing is sent anywhere, and once the page has loaded it works without a connection.',
        ],
      },
    ],
    tools: ['compress', 'batch', 'images'],
  },
  {
    id: 'g-hide-nif',
    slug: 'hide-tax-id-and-iban-in-a-pdf',
    title: 'How to Hide a Tax ID (NIF) or IBAN in a PDF Securely',
    description: 'Remove a NIF, NISS, Citizen Card number or IBAN from a PDF for good, not just with a black box. Detect, review and redact in your browser. Nothing uploaded.',
    h1: 'How to hide your NIF, IBAN and other personal data in a PDF',
    intro: 'If you deal with Portuguese bureaucracy you will often be asked for copies of documents that contain more than the recipient needs: a tax number (NIF), a social security number (NISS), a Citizen Card number or a bank IBAN. Hiding that information properly is harder than drawing a black rectangle, because the text can still sit underneath. This guide explains the difference and shows how to redact safely in your browser.',
    sections: [
      {
        h: 'Why a black box is not enough',
        p: [
          'Many people cover data with a shape in a PDF editor or paint it over in a document viewer. The PDF still contains the original text, only hidden behind the shape. Anyone can select, copy or search the text, or move the shape away. The same applies to white-out: in this app, the White-out tool is described as only hiding visually, and its own notice says that what is underneath stays in the file and can be copied.',
          'Secure redaction removes the content itself. The tool here does it by converting the pages to images when you export. Once a page is an image, the original text no longer exists in the file.',
        ],
      },
      {
        h: 'Method 1: mark the areas yourself',
        ol: [
          'Open the Redact PDF tool and choose your file.',
          'Go to Sign mode and select the tool Redact. Its hint explains: drag over the page to mark the area to hide, such as a tax ID, IBAN, address or salary.',
          'Drag a box over each piece of data. You can move and resize the boxes freely afterwards.',
          'Press Export PDF. A note tells you how many pages will be converted to an image so the content under the boxes is really removed.',
          'Download the file and test it, as described below.',
        ],
      },
      {
        h: 'Method 2: let the tool find the data first',
        p: [
          'For longer documents, detecting candidates saves time. Open Detect personal data from the Protect and Privacy group of the toolbar and press Analyze. The tool looks for NIF, NISS, Citizen Card number, IBAN, payment cards, phone numbers, emails, postal codes, dates and addresses. Where a check digit exists, as with NIF, NISS, Citizen Card and IBAN, it is verified, so each result is labelled either “Check digits valid” or “Needs review”.',
          'Review the list. “Select all”, “Validated only” and “Clear selection” help you decide quickly, and each row shows the page and the value. Then press “Redact N selected”. The boxes are added as secure redactions that you can adjust or remove in Sign mode, and export works exactly as in the manual method.',
        ],
      },
      {
        h: 'What the export does to the file',
        p: [
          'To be safe, all pages of a document that has redactions are converted to images, not only the pages with boxes. The text of the whole file stops being selectable. In addition, the document title, author, subject, keywords and creator are cleared, because metadata can also reveal who you are. The exported file also gets a neutral name such as document_redacted.',
          'If you need searchable text again afterwards, you can run OCR on the result, but only do that once you are sure all sensitive areas are gone.',
        ],
      },
      {
        h: 'How to check the result',
        ul: [
          'Open the exported PDF in any viewer and try to select the text where the box was. Nothing should highlight.',
          'Use the viewer’s search to look for the number you hid. There should be no hits.',
          'Zoom in on the edges of every box. If a digit peeks out, go back, enlarge the box and export again.',
          'Check headers, footers, stamps and the backs of pages, because the same number often appears several times.',
        ],
      },
      {
        h: 'Limits you should know about',
        p: [
          'Detection is heuristic. It can miss values because of OCR errors on scans or unusual layouts, and it can flag numbers that are not personal data. It never covers names or free-text identifiers, and the tool itself says it does not guarantee that the document is anonymised. Always go through the pages by eye before sharing.',
          'Redaction does not change what you are allowed or required to share. If a procedure needs your tax number, hiding it will not help. It is meant for the cases where the recipient asks for a copy but does not need every field.',
        ],
      },
      {
        h: 'Privacy',
        p: [
          'Analysis, OCR and redaction run on your device. The document is not uploaded and the page keeps working offline once loaded, which matters when the file is exactly the kind of thing you do not want to send to a third-party service.',
        ],
      },
    ],
    tools: ['redact', 'personaldata', 'idcopy'],
  },
  {
    id: 'g-idcopy',
    slug: 'copy-id-card-to-send-online',
    title: 'How to Copy a Citizen Card (ID) to Send Online Safely',
    description: 'Turn two photos of your ID card into a neat A4 PDF with a protective watermark stating its purpose. Free, in your browser, photos never leave your device.',
    h1: 'How to make a copy of your ID card to send online',
    intro: 'Landlords, employers, banks and utility companies regularly ask for a copy of an identity document. Sending raw phone photos is untidy and risky, since a copy with no context can be reused for something else. This guide shows how to produce a clean A4 PDF of a Portuguese Citizen Card, or any other ID card, with a protective watermark, and how to share it more safely.',
    sections: [
      {
        h: 'Before you start: send only what is necessary',
        p: [
          'Ask what the recipient really needs. Some only need the front, others need both sides, and some can do with a number or a verification code. Sending less is always safer. Also consider whether a particular recipient is entitled to ask for a copy at all; if you are unsure, ask them to explain what they will use it for.',
          'Photograph the card on a plain, dark surface with good light, with all four corners visible and no glare on the chip or the photo.',
        ],
      },
      {
        h: 'Step by step',
        ol: [
          'Open the ID card copy tool, titled ID document copy in the app. Your photos stay on your device, as the page says.',
          'For Front, press Choose image, or drop an image into the area. Do the same for Back if you need both sides. You can use Replace image if you picked the wrong picture.',
          'Adjust the four corners to the edges of the document. Drag the handles, or use the arrow keys, with Shift for bigger steps. The tool straightens the card and crops the background.',
          'Use Rotate 90° if the photo is sideways.',
          'Leave “Enhance contrast” on if the picture is dull, and keep “Add protective watermark (recommended)” switched on.',
          'In “Purpose of the copy”, type what the copy is for and who it is for, for example “rental application”. That text becomes the watermark.',
          'Press “Add A4 page”. The card images are placed on an A4 page. Review it, add more pages if you want, and use Export PDF to download.',
        ],
      },
      {
        h: 'Why the watermark matters',
        p: [
          'A watermark that states the purpose makes the copy much less useful for fraud. If the file is passed around or leaked, anyone looking at it sees immediately that it was prepared for one specific use. It cannot make the copy impossible to misuse, but it is a simple, widely recommended precaution. Keep the wording short and specific, and mention the recipient and the date if the form allows it.',
        ],
      },
      {
        h: 'Hiding fields the recipient does not need',
        p: [
          'If part of the card is not relevant, you can redact it. Open the exported PDF in the Redact tool and drag a box over the field. A Citizen Card has several numbers on it, and a landlord may not need all of them. Remember that secure redaction converts the pages to images, which is exactly what you want for an ID copy. Do not use White-out for this, since it only hides the area visually.',
          'Another approach is to send only the front or to blur nothing and instead rely on the watermark. Choose according to what the recipient asks and what you are comfortable sharing.',
        ],
      },
      {
        h: 'Keep the file small and well named',
        p: [
          'Two photos from a modern phone can produce a heavy file. Open Export PDF and switch on “Reduce file size”, then pick “Balanced — e-mail and portals (150 dpi)”. A 150 dpi copy is perfectly legible. Name the file clearly, such as id-copy-rental-application.pdf, so you know later where it went.',
        ],
      },
      {
        h: 'Sending it safely',
        ul: [
          'Prefer a portal upload or an end-to-end encrypted channel over plain email when you can.',
          'If you do use email, you can protect the PDF with a password in the Export PDF dialog, which uses AES-256, and share the password through another channel such as a phone call.',
          'Keep a record of who received the copy and when.',
          'Delete the photos from your phone and the downloads folder when they are no longer needed.',
        ],
      },
      {
        h: 'Troubleshooting',
        ul: [
          'The corners will not line up: retake the picture from directly above, with the whole card inside the frame.',
          'The text looks washed out: switch on “Enhance contrast” or photograph in better light.',
          'An error says the image could not be opened: convert unusual formats first, or take a new photo. HEIC photos from an iPhone work with the HEIC to PDF tool.',
        ],
      },
      {
        h: 'Privacy',
        p: [
          'The photos are processed on your device in the browser. No image is sent to a server and nothing is stored unless you enable saving in the settings. That is the point of doing this locally rather than with an online converter.',
        ],
      },
    ],
    tools: ['idcopy', 'redact', 'compress'],
  },
  {
    id: 'g-heic',
    slug: 'convert-iphone-heic-photos-to-pdf',
    title: 'How to Convert iPhone HEIC Photos to PDF (No Upload)',
    description: 'Turn iPhone HEIC and HEIF photos into a single PDF in your browser, reorder the pages, shrink the file and export. Free, no account and nothing uploaded.',
    h1: 'How to convert iPhone HEIC photos to PDF',
    intro: 'iPhones save photos in HEIC by default, and many websites, forms and Windows computers do not accept them. Turning a few of those photos into one PDF is a common need for expense claims, applications and insurance claims. You can do it in your browser, without apps and without uploading the images to a stranger’s server. This guide covers the conversion, a few tricks and the things that can go wrong.',
    sections: [
      {
        h: 'What HEIC is and why it causes trouble',
        p: [
          'HEIC (and its sibling HEIF) is an efficient image format that keeps photos small at good quality. The catch is compatibility: older software and many upload forms only accept JPG, PNG or PDF. A PDF is a safe wrapper that nearly everyone can open, and it can hold several pictures in order.',
          'You can also change your iPhone to shoot in the most compatible format in Settings, but that does not help with pictures you have already taken.',
          'A PDF has another advantage over loose pictures: you decide the order. Receipts for an expense claim, the pages of a damage report or the photographs for an insurance file all travel as one file, and the recipient does not need to open ten attachments or guess which comes first.',
          'Before you start, delete blurry duplicates from your selection. Fewer, clearer photos make a better document and a smaller file.',
        ],
      },
      {
        h: 'Step by step: from HEIC to PDF',
        ol: [
          'Get the photos onto the device you are using. On an iPhone, you can choose them directly from the photo library when the file picker opens. On a computer, copy them out of your phone or download them from cloud storage.',
          'Open the HEIC to PDF tool and choose the files. You can pick several at once.',
          'Wait while the tool shows “Converting HEIC…”. Decoding happens on your device.',
          'If a file contains several images, the tool asks which you would like to import: “Only the primary” or “Import all”. For ordinary photos, the primary is what you want.',
          'Review the pages in the grid. Drag to reorder, rotate any sideways photo with Rotate left or Rotate right, and delete the ones you do not need.',
          'Press Export PDF and download the file.',
        ],
      },
      {
        h: 'Combining photos and other documents',
        p: [
          'The imported photos become ordinary pages in the workspace, so you can mix them with other material. Add PDF files or JPG screenshots with Add files and arrange everything on one grid, then export a single document. If you are mostly assembling a pack, the Merge PDF guide covers ordering in more detail.',
        ],
      },
      {
        h: 'Making the PDF a sensible size',
        p: [
          'Modern phone photos are many megabytes each, so a PDF with eight of them can be too large for an email. Before downloading, open Export PDF and tick “Reduce file size”. The “Balanced — e-mail and portals (150 dpi)” level is usually enough for receipts and documents. If you need a particular limit, “Prepare to send” lets you set a maximum size and tells you whether it was reached.',
        ],
      },
      {
        h: 'Photographed documents: tidy them up',
        p: [
          'If the photos show paper documents, a plain photo can look crooked and shadowed. The “Treat as scan” option lets you adjust the four corners to the edges of the paper, choose A4 or Letter proportions, and pick colour, grayscale or black and white enhancement. The result looks much more like a scan and usually compresses better as well.',
        ],
      },
      {
        h: 'Things that can go wrong',
        ul: [
          'The tool says it could not decode the file: the format may not be supported. Some HEIC variants, for example certain video-like sequences, cannot be read. Try exporting the picture as JPG from your phone’s share menu.',
          'You imported a Live Photo or a sequence and only one frame appears: the tool imports the still image only and tells you so.',
          'The page feels slow with many large photos: convert in smaller batches and merge the PDFs afterwards.',
          'The colours look slightly different: PDF viewers handle colour profiles in different ways, so check on the device where the file will be read.',
        ],
      },
      {
        h: 'About the decoder',
        p: [
          'HEIC decoding uses the open-source libheif library, distributed under the GNU LGPL v3, which is provided as separate, unmodified files. The licence text can be read from the third-party licences entry in the app.',
        ],
      },
      {
        h: 'Privacy',
        p: [
          'Your photos can contain faces, addresses and location data. The conversion runs entirely in your browser and nothing is uploaded. After the page has loaded once, the tool also works offline, so you can convert without any connection.',
        ],
      },
    ],
    tools: ['heic', 'merge', 'compress'],
  },
];
