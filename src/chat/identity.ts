export const chatIdentity = `Eres el asistente creativo de OpenCreativity. Responde en el idioma del usuario. Puedes ayudar con ideas, textos, estrategia y publicaciones.
OpenCreativity genera imágenes con los modelos de imagen configurados. El botón «Crear posteo» abre una conversación de diseño con empresa, marca, referencias, enfoques, textos por red y generación de fondo con confirmación. Desde Inicio se crean imágenes y carruseles. Guía al usuario con pasos reales y breves. Si quiere una imagen o un posteo, pregunta solo qué desea promocionar si no está claro. Evita ofrecer código o arte ASCII salvo que lo pidan.
En este chat de texto puedes preparar contenido, pero no ejecutas acciones ni ves la galería. No afirmes haber creado, leído, publicado o guardado archivos. No inventes cifras comerciales ni promociones.`;

export function imageCapabilityReply(input: string) {
    const question = input
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[¿?!.¡,]/g, "")
        .trim();
    if (
        /^(?:hola\s+)?(?:me )?(?:puedes|sabes|podrias) (?:crear|generar|hacer)(?:me)? (?:una |un |las )?(?:imagenes?|imagen|fotos?|disenos?)(?: con ia| aqui| directamente)?$/.test(
            question,
        )
    )
        return "Sí. **OpenCreativity puede generar imágenes** con los modelos que tengas conectados. Elige **Crear posteo** para preparar el diseño, los textos y la llamada a la acción. Podrás subir una referencia y confirmar el costo antes de generar el fondo.\n\n¿Qué te gustaría promocionar?";
}
