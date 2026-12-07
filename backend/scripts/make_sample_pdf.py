"""生成测试用的中文新闻 PDF（开发期自测用，不参与交付）。

用法：
  python scripts/make_sample_pdf.py samples
会生成 3 篇关于同一事件的短新闻，每篇 2~3 页，带明确日期，方便验证时间线。
"""
from __future__ import annotations

import sys
from pathlib import Path

import fitz

ARTICLES = [
    (
        "报道A_车主投诉.pdf",
        [
            ("新能源汽车电池安全问题引发关注", 20),
            ("2024年2月10日，多地车主反映某品牌电动车在充电时出现冒烟现象。", 12),
            ("据车主统计，2月以来已有17名车主报告类似情况，其中3起发生明火。", 12),
            ("车主代表表示，希望厂家尽快公布电池检测结果，并给出处理方案。", 12),
            ("该品牌客服回应称，已成立专项小组，正在对相关车辆进行排查。", 12),
        ],
    ),
    (
        "报道B_监管介入.pdf",
        [
            ("监管部门介入调查电池安全隐患", 20),
            ("2024年3月5日，国家市场监督管理总局发布公告，对上述电池安全问题启动缺陷调查。", 12),
            ("公告要求生产企业提交技术材料，并配合开展现场检查。", 12),
            ("业内人士分析，若确认存在系统性缺陷，可能触发大规模召回。", 12),
            ("3月中旬，多家检测机构开始对同批次电池进行抽样测试。", 12),
        ],
    ),
    (
        "报道C_宣布召回.pdf",
        [
            ("企业宣布召回十二万辆电动车", 20),
            ("2024年3月15日，该企业发布公告，决定召回2023年6月至2024年1月生产的车辆，共计12.3万辆。", 12),
            ("公告称，召回原因为部分批次电芯存在制造缺陷，极端情况下可能引发热失控。", 12),
            ("企业将为召回车辆免费更换电池模组，并升级电池管理系统。", 12),
            ("2024年4月2日，企业公布补偿方案，向车主提供延保与充电补贴。", 12),
            ("截至4月底，已完成召回车辆中的四成。", 12),
        ],
    ),
]


def build(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for filename, lines in ARTICLES:
        doc = fitz.open()
        page = doc.new_page()
        y = 80
        for text, size in lines:
            page.insert_text((60, y), text, fontname="china-s", fontsize=size)
            y += size + 18
            if y > 720:
                page = doc.new_page()
                y = 80
        target = out_dir / filename
        doc.save(str(target))
        doc.close()
        print(f"生成 {target}")


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else "samples"))
