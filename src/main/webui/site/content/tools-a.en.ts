import type { ToolPageContent } from '../types';

export const toolsAEn: ToolPageContent[] = [
  {
    id: 'organize', slug: 'organize-pdf', app: 'organize', name: 'Organize PDF',
    title: 'Organize PDF Pages Online Free, With No Uploads Needed',
    description: 'Organize PDF pages in your browser: reorder, rotate, duplicate and delete pages, combine files and export a fresh PDF. Free, and nothing is uploaded.',
    h1: 'Organize PDF: reorder, rotate and delete pages',
    intro: 'Open one or several PDFs (and images) and see every page in a grid. Drag pages into a new order, straighten the crooked ones, delete the extras and export a new PDF. Your original files are never modified.',
    steps: [
      'Click “Choose files” or drop PDFs and images onto the “Drop PDFs or images here” area.',
      'Click a page to select it; hold Ctrl or Shift to pick several. On a phone, switch on “Select multiple”.',
      'In the “Pages” group of the toolbar, choose “Rotate right”, “Duplicate”, “Delete”, “Reverse” or “Blank page”.',
      'To change the order, drag pages, or use “Move left” and “Move right” (Alt with the arrow keys works too).',
      'Made a mistake? Press Ctrl+Z. When you are happy, “Export PDF” builds the final document.',
    ],
    sections: [
      { h: 'What it is for', p: [
        'PDFs rarely arrive exactly as you need them: one scanned page is upside down, an attachment is out of sequence, or there is a blank sheet at the end. Here you get thumbnails of every page and fix all of it in one place, with nothing to install.',
        'It is also the starting point for the other tools. Whatever you arrange stays available for signing, compressing, splitting or numbering before you export.' ] },
      { h: 'Typical jobs', ul: [
        'Putting a lease, proof of income and a receipt into one submission.',
        'Straightening sideways scans before sending them to an office or portal.',
        'Dropping cover sheets or unneeded annexes before sharing a report.',
        'Reversing a document that was scanned back to front, or interleaving fronts and backs that were scanned separately.' ] },
      { h: 'Helpers inside the grid', p: [
        'Besides rotate and delete, there are “Find duplicate pages” and “Remove blank pages”. They suggest candidates but always ask you to confirm before deleting, and pages with marks are never selected automatically.',
        'You can also split or extract pages, crop margins and fit to A4. Each of those has its own explainer page on this site.' ] },
      { h: 'Privacy', p: [
        'Processing happens in your browser. Files are not sent to any server, and once the page has loaded the app keeps working without a connection. Your work is only saved in this browser if you switch that option on in the settings.' ] },
      { h: 'When something goes wrong', ul: [
        'A password-protected PDF asks for the password when you open it; without it the pages cannot be read.',
        'Very large files can be slow to show thumbnails; use “Show more pages” to load further.',
        'Only PDFs and images are accepted. Other formats are refused with a notice.' ] },
    ],
    faq: [
      ['How do I change the page order of a PDF?', 'Open the PDF, drag the thumbnails into the order you want (or use the move buttons) and export. The original file is not modified.'],
      ['Can I rotate just some pages?', 'Yes. Select the pages and use “Rotate left” or “Rotate right”. The rest stay as they were.'],
      ['Can I undo a change?', 'Yes: Ctrl+Z, Ctrl+Shift+Z to redo, or the undo button in the header.'],
      ['Is my PDF sent to a server?', 'No. Everything runs on your device inside the browser.'],
      ['Can I mix images and PDFs?', 'Yes. Images become pages and can be reordered together with the rest.'],
      ['Is there a page limit?', 'There is no fixed limit; what matters is your device’s memory. Very large files may feel slow.'],
    ],
    related: ['merge', 'rotate', 'removepages', 'split', 'compress'],
  },
  {
    id: 'sign', slug: 'sign-pdf', app: 'sign', name: 'Sign PDF',
    title: 'Sign PDF Online Free: Add Your Signature, No Uploads',
    description: 'Sign a PDF in your browser with a drawn or photographed signature, and add dates, text and tick marks. Free, and the document is never uploaded anywhere.',
    h1: 'Sign a PDF online with your own signature',
    intro: 'Build your signature from a photo on paper, or draw it with a mouse or finger, place it where it belongs and export the signed PDF. You can also add dates, text, ticks and stamps.',
    steps: [
      'Open the PDF and switch to “Sign” mode in the header.',
      'In the “Signatures” panel choose “Image” to upload a photo of your signature, or “Draw” to make one with a mouse, touchpad or finger.',
      'Drag over the page to mark the signature area, or click once to place it at the default size.',
      'Move it, and resize it with the blue dot. “Initial every page” repeats it on the other pages.',
      'If needed, use the “Date”, “Text”, “Check ✓”, “Cross ✗” or “Stamp” tools.',
      'Click “Export PDF” and pick the “Normal” or “Scanned” format.',
    ],
    sections: [
      { h: 'What this signature is, and is not', p: [
        'The signature is an image placed on the page, the same as signing paper by hand. It suits simple contracts, consent forms, declarations and forms that only ask for a visible signature.',
        'It is not a qualified digital signature such as those made with a national ID card or a mobile digital key. If the organization receiving your document insists on a qualified signature, you will need that organization’s own mechanism.' ] },
      { h: 'Making it look natural', p: [
        'To make the ink look like a real pen you can adjust the pen, pressure, irregularity and tilt. If you upload a photo, the paper background is removed automatically, and “New variation” generates another natural take on the ink.',
        'On export, “Normal” keeps the original PDF with selectable text, while “Scanned” imitates a document that was printed, signed and scanned, with a choice of resolution and grayscale.' ] },
      { h: 'Examples', ul: [
        'Signing a tenancy agreement or an addendum without printing it.',
        'Initialing every page of an employment contract with “Initial every page”.',
        'Filling in the date and place with the “Date” and “Text” tools.',
        'Ticking boxes on a form with “Check ✓”.' ] },
      { h: 'Where signatures are stored', p: [
        'Your signature and document are processed on your device. A signature is only kept in this browser if you accept the prompt to save it, and you can delete it at any time from the panel or the privacy settings.' ] },
      { h: 'Troubleshooting', ul: [
        'If the signature photo looks noisy, shoot it in good light on white paper without shadows.',
        'If a mouse is awkward, draw with a finger on a phone or a stylus on a tablet.',
        'If a signature lands in the wrong spot, click it and drag; Delete removes it.' ] },
    ],
    faq: [
      ['How do I sign a PDF without printing it?', 'Open the PDF in “Sign” mode, create your signature, place it on the page and export. No printing or scanning needed.'],
      ['Is the signature legally binding?', 'It is a visual signature, like one on paper. It does not replace a qualified digital signature; check what the receiving party accepts.'],
      ['Can I sign using a photo of my signature?', 'Yes. Choose “Image” and the background is removed automatically.'],
      ['Can I sign on my phone?', 'Yes. The panel works on small screens and you can draw with a finger.'],
      ['Is my signature stored?', 'Only if you agree to save it in this browser. You can delete it whenever you like.'],
      ['Can I sign every page?', 'Yes, “Initial every page” repeats the signature on each page with natural variations.'],
    ],
    related: ['fillform', 'compress', 'merge', 'edittext', 'verifysig'],
  },
  {
    id: 'merge', slug: 'merge-pdf', app: 'merge', name: 'Merge PDF',
    title: 'Merge PDF Files Online Free, No Install or Uploads',
    description: 'Merge PDF files and images into one document, choose the order and export. Runs in your browser, is free, and your files never leave your device.',
    h1: 'Merge PDF: combine several files into one',
    intro: 'Pick at least two PDFs or images, set the order and get a single PDF. It is a quick way to gather every document for an application into one file, with no software and no account.',
    steps: [
      'Open the “Merge PDFs” tool and select at least two PDFs or images.',
      'Check the file list: use “Move up” and “Move down” next to each name to fix the order.',
      'Go into the page grid if you want to delete, rotate or reorder individual pages.',
      'Click “Export PDF”.',
      'Save the result, which is named “combined.pdf” by default.',
    ],
    sections: [
      { h: 'How merging works', p: [
        'Pages follow the order shown, file after file. The output is a new PDF; the originals stay untouched on your computer or phone, so you can repeat the job with a different order.',
        'You can mix PDFs with photos or scans saved as images. The images simply become pages in the final document.' ] },
      { h: 'Practical cases', ul: [
        'Gathering a statement, proof of address and receipts before sending them to a landlord or bank.',
        'Joining the photographed pages of a contract into one document.',
        'Building a tax-filing bundle from invoices and certificates that arrived as separate files.',
        'Adding an appendix to the end of a report.' ] },
      { h: 'Tips for a clean result', ul: [
        'Rename files clearly before choosing them: the list shows those names, which makes ordering easier.',
        'Straighten sideways scans with “Rotate right” in the page grid before exporting.',
        'Delete blank or repeated pages first so the final document is shorter.',
        'If photos make the result heavy, run it through Compress PDF afterwards.' ] },
      { h: 'Before you send it', p: [
        'Check the file size. If the portal you are submitting to has a limit, look up the current value in that portal’s rules and use Compress PDF if necessary.',
        'If any file holds sensitive data, review it before sharing the bundle; merging does not remove anything.' ] },
      { h: 'Privacy', p: [
        'Merging happens in your browser. No file is uploaded to a server, and the app keeps working offline once loaded.' ] },
      { h: 'If the merge fails', ul: [
        'Password-protected PDFs ask for the password on opening; without it they cannot be included.',
        'A corrupted file is refused with a message; try opening it in another viewer to see whether it is valid.',
        'Only PDFs and images are accepted.' ] },
    ],
    faq: [
      ['How can I merge PDFs without installing software?', 'Open the tool, choose your files, set the order and click “Export PDF”. Everything happens in the browser.'],
      ['Can I merge more than two PDFs?', 'Yes. Add as many files as your device can process.'],
      ['Can I change the order after merging?', 'Yes, drag thumbnails in the page grid and export again.'],
      ['Can I combine photos and PDFs?', 'Yes, images and PDFs can go into the same document.'],
      ['Are the original files changed?', 'No. Exporting always creates a new PDF.'],
      ['Are my documents sent over the internet?', 'No. Everything is processed on your device.'],
    ],
    related: ['organize', 'compress', 'jpg2pdf', 'split', 'rotate'],
  },
  {
    id: 'compress', slug: 'compress-pdf', app: 'compress', name: 'Compress PDF',
    title: 'Compress PDF Free to Make It Smaller for Email, No Upload',
    description: 'Compress a PDF for email or portals: pick a level, set a maximum size and see the saving. Free, runs in your browser and the file is never uploaded.',
    h1: 'Compress PDF: make the file smaller to send',
    intro: 'Shrink a PDF by recompressing its images (photos and scans), which is where the weight usually is. Text stays intact and you can set a maximum size. Everything runs in your browser.',
    steps: [
      'Open the PDF and choose “Compress” in the toolbar (or open “Export PDF”).',
      'Switch on “Reduce file size”.',
      'Under “Compression” pick “Light — for printing (200 dpi)”, “Balanced — e-mail and portals (150 dpi)” or “Maximum — on-screen reading only (96 dpi)”.',
      'Optionally use “Prepare to send” and set a “Maximum size”.',
      'Click “Export PDF” and compare the sizes in the final message.',
    ],
    sections: [
      { h: 'What compression does', p: [
        'Most of a PDF’s weight comes from images: photos and scanned pages. The tool recompresses those images at lower resolution. Text and vector graphics stay as they were, so a text-only PDF barely shrinks, and the app tells you when there were no images to reduce.' ] },
      { h: 'Choosing a level', ul: [
        'Light, for documents you will print.',
        'Balanced, for email attachments and portals, and the best starting point.',
        'Maximum, only when the document will be read on screen and legibility is still acceptable.' ] },
      { h: 'Size limits', p: [
        'Many portals and mailboxes reject big attachments. Look up the current limit of the platform you use, then under “Prepare to send” choose a “Maximum size” or enter a value under “Custom”.',
        'If images alone cannot reach the target, you can tick “Allow pages to be converted to images if necessary”; the text on those pages then stops being selectable and quality may drop. If it still falls short, the app says the maximum size could not be reached.' ] },
      { h: 'Scanned documents', p: [
        'To shrink a scan further, the “Scanned” format at 150 dpi in grayscale usually works well. Always review the result, especially small print and signatures.' ] },
      { h: 'Good habits before sending', ul: [
        'Keep a copy of the original: the compressed file is new and lost resolution cannot be recovered.',
        'Open the compressed PDF and check that small figures, stamps and signatures are still readable.',
        'With many files to shrink, the batch tool applies the “Compress for email” recipe to all of them.' ] },
      { h: 'Privacy and limits', p: [
        'Compression runs on your device and nothing is uploaded. Results depend on the content: no fixed reduction is promised, and quality can change.' ] },
    ],
    faq: [
      ['How do I reduce a PDF’s size to email it?', 'Choose “Compress”, switch on “Reduce file size” and use the “Balanced” level. Then export and check the size.'],
      ['Will compression ruin quality?', 'It can lower image resolution, which is why there are three levels. Review the result before sending.'],
      ['Why did my PDF barely shrink?', 'If it is mostly text there are few images to reduce. The app tells you when that happens.'],
      ['Can I set a maximum size?', 'Yes, under “Prepare to send” choose a “Maximum size” or a custom value in MB.'],
      ['Is the text still selectable?', 'Yes, unless you allow pages to be converted to images to reach the limit.'],
      ['Does the file go to a server?', 'No. Compression happens in the browser.'],
    ],
    related: ['batch', 'images', 'merge', 'split', 'ocr'],
  },
  {
    id: 'split', slug: 'split-pdf', app: 'split', name: 'Split PDF',
    title: 'Split PDF Into Pages or Files Free, No Upload Needed',
    description: 'Split a PDF by page ranges, every N pages or one page per file, or extract just the pages you need. Free, runs in your browser, and nothing is uploaded.',
    h1: 'Split a PDF and extract pages',
    intro: 'Break a PDF into several files or pull out only some pages. Type ranges such as “1-3, 5, 8-”, split every N pages, or create one file per page.',
    steps: [
      'Open the PDF and choose “Split / extract” in the “Pages” group.',
      'If you already selected pages in the grid, use “Extract the selected pages”.',
      'Or choose “By ranges” and type, for instance, “1-3, 5, 8-”; each comma-separated part becomes a file.',
      'Alternatively use “Every” N “pages”, or “One page per file”.',
      'Set the “Base name of the files”, check the “Will create N files” message and export.',
    ],
    sections: [
      { h: 'Ranges explained', p: [
        '“1-3” means pages one to three; “5” is page five only; “8-” runs from page eight to the end. If a range falls outside the document, the app names it and tells you how many pages the file has.',
        'With “Merge everything into a single file” the parts all land in one PDF, handy for pulling scattered pages out in order.' ] },
      { h: 'Worked example', p: [
        'Say you have a ten-page PDF and only need pages 2 to 4 and page 9. Type “2-4, 9” under “By ranges” and two files are produced. If you would rather have one PDF with those four pages, switch on “Merge everything into a single file”.',
        'For a twenty-page report in chunks of five, use “Every” 5 “pages”: the message says it will create four files in a ZIP.' ] },
      { h: 'When to use it', ul: [
        'Separating a tax form from an annex you do not want to send.',
        'Extracting the signed page of a contract.',
        'Cutting a big PDF into smaller parts so each fits in an email.',
        'Handing each person their own file from a multi-sheet scan.' ] },
      { h: 'Results and downloads', p: [
        'A single result downloads as a PDF. Several results arrive in one ZIP, so you are not asked to accept lots of downloads in a row. The originals are never changed.' ] },
      { h: 'Privacy', p: [
        'Splitting runs in your browser, with no pages sent to a server, and it keeps working offline after the app has loaded.' ] },
      { h: 'Troubleshooting', ul: [
        'Invalid range message: check that you used commas and numbers within the page total.',
        '“No pages are selected”: go back to the grid and select pages, or use “By ranges”.',
        'Protected PDFs need their password to open.',
        'If the ZIP does not open with a click, extract it with your system’s file manager before attaching the PDFs.' ] },
    ],
    faq: [
      ['How do I extract one page from a PDF?', 'Select the page in the grid, open “Split / extract” and choose “Extract the selected pages”.'],
      ['How do I split a PDF into several files?', 'Use “By ranges”, “Every N pages” or “One page per file”.'],
      ['What does “8-” mean?', 'From page 8 to the last page of the document.'],
      ['Do I get all the files together?', 'When there is more than one, they come in a ZIP.'],
      ['Is the original PDF modified?', 'No, splitting creates new files.'],
      ['Are the files sent over the internet?', 'No. Splitting is done on your device.'],
    ],
    related: ['organize', 'merge', 'removepages', 'compress', 'crop'],
  },
  {
    id: 'redact', slug: 'redact-pdf', app: 'redact', name: 'Redact PDF',
    title: 'Redact PDF Securely Online Free, Nothing Is Uploaded',
    description: 'Redact tax IDs, IBANs, addresses and other data in a PDF with secure redaction that truly removes content. Free, in your browser, with no upload.',
    h1: 'Redact a PDF securely (hide sensitive data)',
    intro: 'Mark the areas to hide and export. Unlike a black rectangle drawn over the top, secure redaction turns the pages into images, so the text that sat underneath really disappears.',
    steps: [
      'Open the PDF and switch to “Sign” mode.',
      'Choose the “Redact” tool in the panel.',
      'Drag over the page to mark each area to hide (tax ID, IBAN, address, salary…).',
      'Move or resize areas if needed; Delete removes the selected one.',
      'Open “Export PDF”, read the notice about pages converted to images and choose the resolution.',
      'Open the final file and try selecting or searching the hidden text to confirm.',
    ],
    sections: [
      { h: 'Hiding is not the same as covering', p: [
        'The “White-out” tool only hides visually: what is underneath remains in the PDF and can be copied. It is for writing over text, not for protecting data. For sensitive information always use “Redact (secure)”.',
        'Many PDFs “censored” with a black box in other programs still let anyone select or search the original text. Here, the page is converted to an image on export.' ] },
      { h: 'What happens on export', ul: [
        'Every page of a document with redacted areas is converted to an image, as a safety measure.',
        'The text on those pages is no longer selectable.',
        'The document’s title, author, subject, keywords and creator are cleared.',
        'You can choose the resolution of the redacted pages.' ] },
      { h: 'Examples', p: [
        'Before sending an invoice, bank statement or declaration, hide the tax number, IBAN or address that does not need to be seen. To search for such data automatically, use the “Detect personal data” tool and review its list.' ] },
      { h: 'How to confirm it worked', ul: [
        'Open the exported PDF in another viewer and try to select text where the redaction is; there should be nothing to select.',
        'Use that viewer’s search for the value you hid; it should find nothing.',
        'Check every page, including headers and footers where the same data may repeat.' ] },
      { h: 'Privacy and limits', p: [
        'Everything happens on your device with no file uploads, and the document is only stored in this browser if you enable that option. Always review the result: the app cannot guarantee that you caught every sensitive item, so look through each page before sharing the file with anyone.' ] },
    ],
    faq: [
      ['How do I hide a tax ID in a PDF?', 'Mark the area with “Redact” in “Sign” mode and export. The page becomes an image, removing the text underneath.'],
      ['Is a black rectangle enough?', 'Not always. The text may stay underneath and be copied. Secure redaction avoids that.'],
      ['What is the difference between “White-out” and “Redact (secure)”?', 'White-out only covers visually. “Redact (secure)” truly removes the content by converting the page to an image.'],
      ['Is the text selectable after redaction?', 'No. The pages become images.'],
      ['Can I undo a redaction?', 'Before exporting, yes: select the area and press Delete, or undo with Ctrl+Z.'],
      ['Is the document sent anywhere?', 'No, everything is processed in the browser.'],
    ],
    related: ['personaldata', 'idcopy', 'protect', 'images', 'sign'],
  },
];
