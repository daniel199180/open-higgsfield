import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export function GET() {
    return new ImageResponse(
        <div style={{ display: "flex", width: "100%", height: "100%", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#06151c", color: "#eaf8fc" }}>
            <div style={{ display: "flex", fontSize: 112, letterSpacing: "-5px" }}>Open<span style={{ color: "#10ccf2" }}>Creativity</span></div>
            <div style={{ display: "flex", fontSize: 38, marginTop: 22 }}>Estudio de imágenes y videos con IA</div>
        </div>,
        { width: 1200, height: 630 },
    );
}
