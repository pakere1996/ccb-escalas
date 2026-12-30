"""Casos de layout com arquivos XLSX inteiramente em memória."""

import json
import unittest
from datetime import date, time
from io import BytesIO

from openpyxl import Workbook

from extrair import COMBINED, PreviewError, RJM, extract


def fixture(team="som", old=False):
    sheet = Workbook().active
    sheet.title = "janeiro 27"
    if team == "som":
        sheet.append([])
        sheet["B4" if old else "C4"] = "DATA"
        if old:
            sheet.merge_cells("B4:C4")
        for col, text in enumerate(("Dia", "SERVIÇO", "INÍCIO", "OFICIAL", "R.J.M."), 4):
            sheet.cell(4, col, text)
    if team == "porta":
        for col, text in enumerate(("Data", "Dia", "Serviço", "Início", "P. PRINCIPAL",
                                    "P. LATERAL", None, "R.J.M."), 2):
            sheet.cell(3, col, text)
    return sheet


def workbook_bytes(sheet):
    buff = BytesIO()
    sheet.parent.save(buff)
    return buff.getvalue()


def preview(sheet, team="som"):
    raw = workbook_bytes(sheet)
    source = BytesIO(raw)
    result = extract(source, team, "2027-01", sheet.title)
    assert source.getvalue() == raw
    return result


class TestPreview(unittest.TestCase):
    def test_som_layouts_and_excluded_areas(self):
        for old in (True, False):
            with self.subTest(old=old):
                ws = fixture(old=old)
                ws["B5" if old else "C5"] = date(2027, 1, 3)
                ws["E5"] = "ENSAIO LOCAL\nCULTO"
                ws["F5"] = "17:00\n19:30"
                ws["G5"] = "Pessoa Á"
                ws["H5"] = "Pessoa B"
                ws["C21"] = "Culto ou reunião extra marcado durante o mês"
                ws["G21"] = "Reserva"
                ws["G29"] = "Observação"
                result = preview(ws)
                self.assertEqual(result["format"], "ccb-escala/v1")
                self.assertEqual(set(result), {"format", "team", "month", "version", "assignments", "warnings"})
                self.assertEqual(result["month"], "2027-01-01")
                self.assertEqual(result["warnings"], [])
                self.assertEqual(result["assignments"], [
                    dict(name="Pessoa Á", date="2027-01-03", shift="all", service=COMBINED, post="Oficial"),
                    dict(name="Pessoa B", date="2027-01-03", shift="morning", service=RJM, post=RJM),
                ])

    def test_period_and_time_formats(self):
        ws = fixture()
        for i, hour in enumerate(("11:59", "12h00", time(17, 59), .75, "19:30:00", None), 5):
            ws[f"C{i}"] = f"{i:02d}/01/2027"
            ws[f"E{i}"] = "Reunião encarregados"
            ws[f"F{i}"] = hour
            ws[f"G{i}"] = "João D’Ávila"
        result = preview(ws)
        self.assertEqual([a["shift"] for a in result["assignments"]],
                         ["morning", "afternoon", "afternoon", "night", "night", "all"])
        self.assertTrue(all(a["service"] == "Reunião de encarregados" for a in result["assignments"]))
        self.assertIn("turno indefinido", result["warnings"][0])

    def test_rejects_wrong_layout_or_empty_results(self):
        ws = fixture()
        ws["C5"], ws["E5"], ws["G5"] = "2027-02-03", "Culto", "Nome"
        with self.assertRaises(PreviewError):
            preview(ws)
        with self.assertRaises(PreviewError):
            preview(ws, "porta")
        with self.assertRaises(PreviewError):
            extract(BytesIO(workbook_bytes(ws)), "som", "2027-01", "inexistente")
        with self.assertRaises(PreviewError):
            extract(BytesIO(workbook_bytes(ws)), "som", "2027-1", ws.title)

    def test_omits_hidden_rows_formula_gaps_and_unstructured_text(self):
        ws = fixture()
        names = ("Pessoa A", "Antiga", "=G5", "Contato 1234", "Nome\nObservação", "nome@teste.invalid")
        for i, name in enumerate(names, 5):
            ws[f"C{i}"], ws[f"E{i}"], ws[f"F{i}"], ws[f"G{i}"] = date(2027, 1, i), "CULTO", "19h30", name
        ws.row_dimensions[6].hidden = True
        result = preview(ws)
        self.assertEqual(len(result["assignments"]), 1)
        message = json.dumps(result, ensure_ascii=False)
        for private in names[1:]:
            self.assertNotIn(private.splitlines()[0], message)
        self.assertIn("oculta", message)
        self.assertIn("fórmula", message)

    def test_rjm_separate_time_and_exceptions(self):
        ws = fixture()
        for i, day, start in [(5, 3, None), (6, 10, "15:30"), (7, 11, None)]:
            ws[f"C{i}"], ws[f"E{i}"], ws[f"F{i}"], ws[f"H{i}"] = (
                date(2027, 1, day), "Reunião de Jovens e Menores (R.J.M.)", start, "Exemplo")
        self.assertEqual([a["shift"] for a in preview(ws)["assignments"]], ["morning", "afternoon", "all"])

    def test_porta_four_positions_no_assumption_about_rehearsal(self):
        ws = fixture("porta")
        ws["B5"], ws["D5"], ws["E5"] = date(2027, 1, 3), "ENSAIO LOCAL + CULTO", "17h00 / 19h30"
        ws["F5"], ws["G5"], ws["H5"], ws["I5"] = "Titular A", "Titular B", "Apoio", "Outra"
        ws["L5"], ws["U5"] = "Controle", "Obs interna"
        result = preview(ws, "porta")
        self.assertIn("ensaio", " ".join(result["warnings"]))
        self.assertEqual([(a["post"], a["service"], a["shift"]) for a in result["assignments"]],
                         [("Principal", "Culto", "night"), ("Lateral", "Culto", "night"),
                          ("Lateral (apoio)", "Culto", "night"), (RJM, RJM, "morning")])
        self.assertNotIn("Obs interna", str(result))

    def test_porteiros_regular_merged_patio_and_month_boundary(self):
        ws = fixture("porteiros")
        ws["F6"], ws["H6"], ws["J6"] = date(2027, 1, 3), "2027-01-04", "07/01/27"
        for c in (6, 8, 10):
            for r, label in enumerate(("CENTRAL", "Lateral / banheiro", "PÁTIO", None), 7):
                ws.cell(r, c, label)
                ws.cell(r, c + 1, "Pessoa " + chr(65 + r))
            ws.merge_cells(start_row=9, end_row=10, start_column=c, end_column=c)
        ws["F4"] = "Dupla mensal"
        ws["H38"], ws["H39"], ws["I39"] = date(2027, 2, 1), "Central", "Outro mês"
        ws["F14"], ws["F15"], ws["G15"] = date(2027, 1, 11), "Central", "Dia incorreto"
        ws["M7"] = "Quadro especial"
        result = preview(ws, "porteiros")
        self.assertEqual(len(result["assignments"]), 12)
        self.assertEqual(sum(a["post"] == "Pátio" for a in result["assignments"]), 6)
        self.assertTrue(all(a["shift"] == "all" for a in result["assignments"]))
        self.assertIn("dia inesperado", str(result["warnings"]))
        self.assertIn("duplas", str(result["warnings"]))
        for excluded in ("Outro mês", "Dupla mensal", "Dia incorreto", "Quadro especial"):
            self.assertNotIn(excluded, str(result))

    def test_duplicate_name_remains_unresolved(self):
        ws = fixture("porta")
        ws["B5"], ws["D5"], ws["E5"] = date(2027, 1, 3), "Culto", "19:30"
        ws["F5"], ws["G5"] = "Titular", "Titular"
        result = preview(ws, "porta")
        self.assertEqual(len(result["assignments"]), 2)
        self.assertIn("identidade", str(result["warnings"]))

    def test_version_only_tracks_preview(self):
        ws = fixture()
        ws["C5"], ws["E5"], ws["F5"], ws["G5"] = date(2027, 1, 3), "Culto", "19:30", "Nome"
        initial = preview(ws)["version"]
        ws["U25"] = "Controle interno"
        self.assertEqual(preview(ws)["version"], initial)
        ws["G5"] = "Outro nome"
        self.assertNotEqual(preview(ws)["version"], initial)


if __name__ == "__main__":
    unittest.main()
