// The two library files are emitted unmodified as separately replaceable assets.
onmessage = async ({ data }) => {
  try {
    importScripts(data.libraryUrl);
    const heif = await libheif({ locateFile: () => data.wasmUrl });
    const decoder = new heif.HeifDecoder();
    const images = decoder.decode(data.buffer);
    const ids = heif.heif_js_context_get_list_of_top_level_image_IDs(decoder.decoder);
    if (!Array.isArray(ids) || !images?.length || ids.length !== images.length || ids.length !== data.expectedIds.length || ids.some(id => !data.expectedIds.includes(id))) throw Error('uninspected image');
    let indices = ids.map((_, i) => i);
    if (!data.all) {
      const primary = ids.indexOf(data.primary);
      if (primary < 0 && data.requirePrimary) throw Error('missing primary');
      indices = [primary < 0 ? 0 : primary];
    }
    const result = [];
    for (const index of indices) {
      const image = images[index];
      const width = image.get_width(), height = image.get_height();
      if (!width || !height || width > 8192 || height > 8192 || width * height > 16000000) throw Error('budget');
      const pixels = new ImageData(width, height);
      const decoded = await new Promise((resolve, reject) => image.display(pixels, value => value ? resolve(value) : reject(Error('decode failed'))));
      result.push(decoded);
    }
    postMessage({ images: result });
  } catch (error) { postMessage({ error: String(error) }); }
};
