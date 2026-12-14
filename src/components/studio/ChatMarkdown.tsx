import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function ChatMarkdown({ content }: { content: string }) {
    return (
        <div className="break-words text-[15px] leading-7 [overflow-wrap:anywhere] [&_p]:my-2 [&_p]:whitespace-pre-line [&_strong]:font-bold [&_h1]:text-xl [&_h2]:text-lg [&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_pre]:overflow-auto [&_pre]:rounded-xl [&_pre]:bg-black/50 [&_pre]:p-3 [&_code]:text-sm [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3">
            <Markdown
                skipHtml
                remarkPlugins={[remarkGfm]}
                components={{
                    img: ({ alt }) => <span>{alt}</span>,
                    a: ({ href, children }) =>
                        href && /^https?:\/\//i.test(href) ? (
                            <a href={href} className="text-brand underline" target="_blank" rel="noopener noreferrer">
                                {children}
                            </a>
                        ) : (
                            <span>{children}</span>
                        ),
                    table: ({ children }) => (
                        <div className="overflow-x-auto">
                            <table>{children}</table>
                        </div>
                    ),
                }}
            >
                {content}
            </Markdown>
        </div>
    );
}
