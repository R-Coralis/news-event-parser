"""Markdown → DOCX。

不用 pandoc（Windows 上部署是灾难），走 markdown-it 的 token 流逐种映射到 python-docx。
标题、段落、项目符号、粗体、引用、代码块都能保留层级，Word 里打开是正常的导航结构。
"""
from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt
from markdown_it import MarkdownIt

CN_FONT = "宋体"
CN_HEADING_FONT = "黑体"


def md_to_docx(markdown_text: str, out_path: Path, doc_title: str = "") -> Path:
    document = Document()
    _setup_styles(document)

    md = _parser()
    tokens = md.parse(markdown_text or "")

    list_stack: list[str] = []
    index = 0
    while index < len(tokens):
        token = tokens[index]

        if token.type == "heading_open":
            level = int(token.tag[1]) if token.tag[1:].isdigit() else 1
            inline = tokens[index + 1] if index + 1 < len(tokens) else None
            heading = document.add_heading(level=min(level, 4))
            if inline is not None and inline.type == "inline":
                run = heading.add_run(inline.content)
                run.font.name = CN_HEADING_FONT
                run._element.rPr.rFonts.set(qn("w:eastAsia"), CN_HEADING_FONT)
            index += 3
            continue

        if token.type in ("bullet_list_open", "ordered_list_open"):
            list_stack.append("List Bullet" if token.type == "bullet_list_open" else "List Number")
            index += 1
            continue

        if token.type in ("bullet_list_close", "ordered_list_close"):
            if list_stack:
                list_stack.pop()
            index += 1
            continue

        if token.type == "inline":
            style = list_stack[-1] if list_stack else None
            paragraph = document.add_paragraph(style=style)
            _add_inline_runs(paragraph, token)
            index += 1
            continue

        if token.type in ("fence", "code_block"):
            paragraph = document.add_paragraph()
            run = paragraph.add_run(token.content.rstrip())
            run.font.name = "Consolas"
            run.font.size = Pt(9)
            index += 1
            continue

        if token.type == "blockquote_open":
            index += 1
            continue

        index += 1

    _add_footer(document, doc_title)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(out_path))
    return out_path


def _parser() -> MarkdownIt:
    try:
        return MarkdownIt("gfm-like", {"linkify": False})
    except ValueError:
        return MarkdownIt("commonmark")


def _add_inline_runs(paragraph, inline_token) -> None:
    bold = False
    for child in inline_token.children or []:
        if child.type == "strong_open":
            bold = True
            continue
        if child.type == "strong_close":
            bold = False
            continue
        if child.type in ("text", "code_inline"):
            run = paragraph.add_run(child.content)
            run.bold = bold
            run.font.name = CN_FONT
            run._element.rPr.rFonts.set(qn("w:eastAsia"), CN_FONT)


def _setup_styles(document) -> None:
    style = document.styles["Normal"]
    style.font.name = CN_FONT
    style.font.size = Pt(11)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), CN_FONT)
    style.paragraph_format.line_spacing = 1.5
    style.paragraph_format.space_after = Pt(6)

    for name, size in (("Heading 1", 18), ("Heading 2", 15), ("Heading 3", 13), ("Heading 4", 12)):
        try:
            heading = document.styles[name]
        except KeyError:
            continue
        heading.font.name = CN_HEADING_FONT
        heading.font.size = Pt(size)
        heading.element.rPr.rFonts.set(qn("w:eastAsia"), CN_HEADING_FONT)


def _add_footer(document, doc_title: str) -> None:
    section = document.sections[0]
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER

    if doc_title:
        run = footer.add_run(f"{doc_title}　　")
        run.font.size = Pt(9)

    page = footer.add_run()
    page.font.size = Pt(9)
    _insert_field(page, "PAGE")


def _insert_field(run, field_code: str) -> None:
    """插入 Word 域代码（页码），python-docx 没有直接 API，只能写 XML。"""
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = field_code
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(end)
