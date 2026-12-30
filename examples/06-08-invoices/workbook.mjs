import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const dependencyRoot = process.env.INVOICE_NODE_MODULES;
const requireArtifact = dependencyRoot
  ? createRequire(path.join(dependencyRoot, "..", "invoice-example.cjs"))
  : createRequire(import.meta.url);
const artifactPath = requireArtifact.resolve("@oai/artifact-tool");
const { Workbook, SpreadsheetFile } = await import(
  (await import("node:url")).pathToFileURL(artifactPath).href
);

const [outputDir, previewPath] = process.argv.slice(2);
if (!outputDir) throw new Error("用法: node workbook.mjs 输出目录 [预览图片路径]");
const rows = JSON.parse(await fs.readFile(path.join(outputDir, "rows.json"), "utf8"));
const workbook = Workbook.create();
const sheet = workbook.worksheets.add("票据汇总");
const format = "#,##0.00";
const lastRow = rows.length + 4;
const statusLabels = { included: "计入", duplicate: "重复", review: "待核" };

sheet.showGridLines = false;
sheet.getRange("A1").values = [["票据汇总 | 合成测试数据"]];
sheet.getRange("A1:I1").format.fill = "#17385A";
sheet.getRange("A1:I1").format.font.color = "#FFFFFF";
sheet.getRange("A1:I1").format.font.bold = true;
sheet.getRange("A1:I1").format.rowHeight = 26;
sheet.getRange("A2").values = [["计入合计（CNY）"]];
sheet.getRange("B2").formulas = [[`=SUM(G5:G${lastRow})`]];
sheet.getRange("B2").setNumberFormat(format);
sheet.getRange("A2:B2").format.font.bold = true;
sheet.getRange("A4:I4").values = [[
  "源文件", "发票号", "开票日期", "销售方", "项目", "原金额", "计入金额", "状态", "备注",
]];
sheet.getRange("A4:I4").format.fill = "#D8EAF9";
sheet.getRange("A4:I4").format.font.bold = true;
sheet.getRange(`A5:I${lastRow}`).values = rows.map(row => [
  row.source, row.id ?? null, row.date ?? null, row.seller ?? null, row.item ?? null,
  row.total == null ? null : Number(row.total), null, statusLabels[row.status], row.note,
]);
sheet.getRange(`G5:G${lastRow}`).formulas = rows.map((_, index) => {
  const row = index + 5;
  return [`=IF(H${row}="计入",F${row},0)`];
});
sheet.getRange(`F5:G${lastRow}`).setNumberFormat(format);
rows.forEach((row, index) => {
  if (row.status !== "included") {
    sheet.getRange(`H${index + 5}:I${index + 5}`).format.fill = "#FFF2CD";
  }
});
const widths = { A: 138, B: 112, C: 109, D: 143, E: 92, F: 92, G: 100, H: 76, I: 310 };
for (const [column, width] of Object.entries(widths)) {
  sheet.getRange(`${column}:${column}`).format.columnWidthPx = width;
}
if (previewPath) {
  const preview = await workbook.render({ sheetName: "票据汇总", range: `A1:I${lastRow}`, scale: 1 });
  await fs.writeFile(previewPath, new Uint8Array(await preview.arrayBuffer()));
}
const xlsx = await SpreadsheetFile.exportXlsx(workbook);
await xlsx.save(path.join(outputDir, "summary.xlsx"));
