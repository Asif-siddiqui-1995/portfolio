import {ArrowUpRight, FileText, Play} from "lucide-react";
import {cloudinaryImage} from "./API";

export default function PortfolioItem({file, type, onDelete, onSelectImage}) {
    return (
        <article className="portfolio-item">
            {/* {file.uploaded && (
                <button
                    type="button"
                    className="portfolio-remove-file"
                    onClick={() => onDelete(file)}
                    aria-label={`Delete ${file.title}`}
                    title="Delete uploaded file"
                >
                    <Trash2 size={15} />
                </button>
            )} */}

            {type === "pdf" && (
                <>
                    <div className="portfolio-pdf-preview">
                        <FileText size={36} />
                        <span>{file.title}</span>

                        <a
                            href={file.src}
                            target="_blank"
                            rel="noreferrer"
                            className="portfolio-view-link"
                        >
                            Open PDF
                            <ArrowUpRight size={15} />
                        </a>
                    </div>

                    <iframe
                        className="portfolio-pdf-frame"
                        src={`${file.src}#toolbar=0&navpanes=0`}
                        title={file.title}
                        loading="lazy"
                    />
                </>
            )}
            {type === "image" && (
                <button
                    type="button"
                    className="portfolio-image-button"
                    onClick={() => onSelectImage(file)}
                    aria-label={`View ${file.title}`}
                >
                    <img
                        src={cloudinaryImage(file.src, 800)}
                        srcSet={`${cloudinaryImage(file.src, 600)} 600w, ${cloudinaryImage(file.src, 1200)} 1200w`}
                        sizes="(max-width: 768px) 100vw, 33vw"
                        alt={file.title}
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                            console.error("Image failed to load:", file.src)
                        }
                    />

                    <span className="portfolio-image-caption">
                        {file.title}
                        <ArrowUpRight size={17} />
                    </span>
                </button>
            )}

            {type === "video" && (
                <div className="portfolio-video-wrap">
                    <video
                        src={file.src}
                        controls
                        playsInline
                        preload="metadata"
                    />

                    <span className="portfolio-video-title">
                        <Play size={14} />
                        {file.title}
                    </span>
                </div>
            )}
        </article>
    );
}
