"""Extrai uma prévia local de designações sem salvar ou recalcular o XLSX."""

import argparse
import hashlib
import json
import posixpath
import re
import sys
import unicodedata
from contextlib import closing
from datetime import date, datetime, time
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter, range_boundaries
from openpyxl.utils.datetime import from_excel
from openpyxl.utils.exceptions import InvalidFileException

FORMAT = "ccb-escala/v1"
TEAMS = ("som", "porta", "porteiros")
RJM = "R.J.M."
COMBINED = "Ensaio local + culto"
LAST_ROW = 64  # Área de designações dos modelos mensais conhecidos.
SERVICES = {
    "CULTO": "Culto",
    "CULTOOFICIAL": "Culto",
    "CULTOEXTRA": "Culto extra",
    "ENSAIOLOCAL": "Ensaio local",
    "ENSAIO": "Ensaio local",
    "RJM": RJM,
    "REUNIAODEJOVENSEMENORES": RJM,
    "REUNIAODEJOVENSEMENORESRJM": RJM,
    "REUNIAOENCARREGADOS": "Reunião de encarregados",
    "REUNIAODEENCARREGADOS": "Reunião de encarregados",
    "ENCARREGADOS": "Reunião de encarregados",
    "REUNIAODEMOCIDADE": "Mocidade",
    "REUNIAOMOCIDADE": "Mocidade",
    "MOCIDADE": "Mocidade",
    "OUTRO": "Outro",
}


class PreviewError(ValueError):
    """Mensagem que pode ser apresentada no terminal sem expor conteúdo de células."""


def key(value):
    """Só para rótulos do modelo. Nomes das pessoas mantêm a grafia original."""
    text = unicodedata.normalize("NFKD", str(value or "")).upper()
    return re.sub("[^A-Z0-9]", "", text)


def date_value(value, epoch):
    if isinstance(value, (int, float)) and 1 <= value < 2958466:
        value = from_excel(value, epoch)
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        for fmt in ("%d/%m/%Y", "%d/%m/%y", "%Y-%m-%d"):
            try:
                return datetime.strptime(value.strip(), fmt).date()
            except ValueError:
                pass
    return None


def shift_for(value, combined_cult=False):
    if isinstance(value, (int, float)) and 0 < value < 1:
        value = from_excel(value)
    if isinstance(value, (datetime, time)) and not combined_cult:
        hour = value.hour
    else:
        hours = re.findall(r"(?<!\d)([01]?\d|2[0-3])[:h][0-5]\d(?::[0-5]\d)?(?!\d)", str(value).lower())
        if len(hours) != (2 if combined_cult else 1):
            return "all"
        hour = int(hours[-1])
    return "morning" if hour < 12 else "afternoon" if hour < 18 else "night"


def row_metadata(stream, sheet_name):
    """A interface read_only do openpyxl omite linhas ocultas e mesclas."""
    hidden, uncached, merged = set(), set(), {}
    with ZipFile(stream) as archive:
        book = ET.fromstring(archive.read("xl/workbook.xml"))
        sheet = next(s for s in book.findall("./{*}sheets/{*}sheet") if s.get("name") == sheet_name)
        rid = next(v for k, v in sheet.attrib.items() if k.endswith("}id"))
        rels = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        target = next(r.get("Target") for r in rels if r.get("Id") == rid)
        path = posixpath.normpath(posixpath.join("xl", target)).lstrip("/")
        with archive.open(path) as xml:
            for _, element in ET.iterparse(xml):
                tag = element.tag.split("}")[-1]
                if tag == "row":
                    if element.get("hidden") in ("true", "1"):
                        hidden.add(int(element.get("r")))
                    element.clear()
                elif tag == "c":
                    if element.find("{*}f") is not None and not element.findtext("{*}v"):
                        uncached.add(element.get("r"))
                    element.clear()
                elif tag == "mergeCell":
                    left, first, right, last = range_boundaries(element.get("ref"))
                    if left == right and left in (6, 8, 10):
                        for row in range(first + 1, min(last, LAST_ROW) + 1):
                            merged[(row, left)] = first
    return hidden, uncached, merged


class Preview:
    def __init__(self, team, month):
        self.team = team
        self.month = date.fromisoformat(month + "-01")
        self.assignments = []
        self.warnings = []
        self.seen = set()

    def warn(self, message):
        if message not in self.warnings:
            self.warnings.append(message)

    def read(self, stream, sheet_name):
        with closing(load_workbook(stream, read_only=True, data_only=True, keep_links=False)) as book:
            if sheet_name not in book.sheetnames or book[sheet_name].sheet_state != "visible":
                raise PreviewError("Escolha uma aba mensal visível pelo nome exato.")
            self.epoch = book.epoch
            self.hidden, self.uncached, self.merged = row_metadata(stream, sheet_name)
            # Ler só a área pública prevista. Matrizes de disponibilidade ficam fora.
            width = {"som": 8, "porta": 9, "porteiros": 11}[self.team]
            self.rows = dict(enumerate(book[sheet_name].iter_rows(
                max_col=width, max_row=LAST_ROW, values_only=True), start=1))

        if self.team == "porteiros":
            self.porteiros()
        else:
            self.sisters()
        if not self.assignments:
            raise PreviewError("Nenhuma designação legível no mês. Confira a aba, o layout e os valores das fórmulas.")
        self.assignments.sort(key=lambda a: a["date"])
        result = dict(format=FORMAT, team=self.team, month=self.month.isoformat(),
                      assignments=self.assignments, warnings=self.warnings)
        digest = hashlib.sha256(json.dumps(result, sort_keys=True).encode()).hexdigest()[:12]
        result["version"] = f"{sheet_name} · {digest}"
        return result

    def value(self, r, c):
        ref = f"{get_column_letter(c)}{r}"
        if ref in self.uncached:
            self.warn(f"{ref} tem fórmula em branco ou sem resultado salvo. Confira no Excel.")
        return self.rows[r][c - 1] if r in self.rows else None

    def in_month(self, day):
        return day and day.replace(day=1) == self.month

    def add(self, r, c, day, shift, service, post, required=False):
        ref = f"{get_column_letter(c)}{r}"
        raw = self.value(r, c)
        if raw is None or raw == "":
            if required:
                self.warn(f"{ref} sem titular legível. Confira o posto.")
            return
        # Não propagar anotações de células, contatos ou valores de erro.
        name = unicodedata.normalize("NFC", str(raw).strip())
        if (not re.fullmatch(r"[^\W\d_](?:[^\W\d_]|[.'’ -]){0,79}", name)
                or key(name) in {"VAGO", "VAGA", "ACONFIRMAR", "AUSENTE", "CANCELADO"}):
            self.warn(f"{ref} sem nome simples. Designação omitida para revisão.")
            return
        mark = (day, service, shift, name.casefold())
        if mark in self.seen:
            self.warn(f"{ref} repete um nome no serviço. Confira a identidade e os postos.")
        self.seen.add(mark)
        self.assignments.append(dict(name=name, date=day.isoformat(), shift=shift,
                                     service=service, post=post))

    def sisters(self):
        sound = self.team == "som"
        service_col, rjm_col = (5, 8) if sound else (4, 9)
        for r, row in self.rows.items():
            labels = [key(v) for v in row]
            if r > 12 or "DATA" not in labels[1:3] or labels[service_col - 1] != "SERVICO":
                continue
            date_col = labels.index("DATA", 1, 3) + 1
            if labels[rjm_col - 1] not in ("RJM", "RJ"):
                continue
            if sound and "OFICIAL" in labels[6]:
                break
            if (not sound and date_col == 2 and labels[5].endswith(("PRINCIPAL", "CENTRAL"))
                    and labels[6].endswith("LATERAL") and labels[7] in ("", "LATERAL", "PLATERAL")):
                break
        else:
            raise PreviewError("Cabeçalho incompatível com o modelo da equipe. Confira as colunas antes de extrair.")

        for r in range(r + 1, LAST_ROW + 1):
            value = self.value(r, date_col)
            if key(value).startswith(("QUANTIDADE", "CULTOOUREUNIAOEXTRA", "CULTOREUNIAOEXTRA")):
                break
            day = date_value(value, self.epoch)
            label = key(self.value(r, service_col))
            if not day:
                if label in SERVICES or label.startswith("ENSAIO"):
                    self.warn(f"Linha {r} sem data válida. Serviço omitido.")
                continue
            if r in self.hidden or not self.in_month(day):
                self.warn(f"Linha {r} oculta ou fora da competência. Confira a omissão.")
                continue

            combined = re.fullmatch(r"ENSAIO(?:LOCAL)?E?CULTO(?:OFICIAL)?", label)
            service = COMBINED if combined else SERVICES.get(label)
            if not service:
                self.warn(f"Linha {r} com serviço desconhecido ou vazio. Confira a omissão.")
                continue
            if service != RJM:
                start = self.value(r, service_col + 1)
                if combined and not sound:
                    service = "Culto"
                    self.warn(f"Linha {r} com ensaio e culto. Confirme à parte quem atende o ensaio.")
                shift = "all" if service == COMBINED else shift_for(start, bool(combined))
                if shift == "all" and service != COMBINED:
                    self.warn(f"Linha {r} com turno indefinido. Confira o horário.")
                if sound:
                    self.add(r, 7, day, shift, service, "Oficial", required=True)
                else:
                    self.add(r, 6, day, shift, service, "Principal", required=True)
                    self.add(r, 7, day, shift, service, "Lateral", required=True)
                    self.add(r, 8, day, shift, service, "Lateral (apoio)")
            # A coluna de R.J.M. tem horário próprio. Um horário explícito
            # só vale para ela quando a linha é da própria reunião.
            rjm_shift = shift_for(self.value(r, service_col + 1)) if service == RJM else "all"
            if rjm_shift == "all" and day.weekday() == 6:
                rjm_shift = "morning"  # Reunião de Jovens e Menores, domingo às 10h.
            self.add(r, rjm_col, day, rjm_shift, RJM, RJM, required=service == RJM)

    def porteiros(self):
        self.warn("Somente quadro regular. Confira à parte reuniões, duplas, extras, ensaios e horários.")
        posts = {"CENTRAL": "Central", "PRINCIPAL": "Central", "LATERAL": "Lateral/banheiro",
                 "LATERALBANHEIRO": "Lateral/banheiro", "BANHEIRO": "Lateral/banheiro", "PATIO": "Pátio"}
        for start in (6, 14, 22, 30, 38):
            for col, weekday in ((6, 6), (8, 0), (10, 3)):
                ref = f"{get_column_letter(col)}{start}"
                days = {date_value(self.value(start, c), self.epoch) for c in (col, col + 1)} - {None}
                if len(days) != 1:
                    if days or any(self.value(r, col + 1) for r in range(start + 1, start + 8)):
                        self.warn(f"Bloco {ref} sem data única legível. Confira a omissão.")
                    continue
                day = days.pop()
                if not self.in_month(day):
                    continue  # A primeira e a última semana podem cruzar competências.
                if start in self.hidden or day.weekday() != weekday:
                    self.warn(f"Bloco {ref} oculto ou em dia inesperado. Confira a omissão.")
                    continue
                found = set()
                for r in range(start + 1, start + 8):
                    label_row = self.merged.get((r, col), r)
                    label = re.sub(r"\d+$", "", key(self.value(label_row, col)))
                    post = posts.get(label)
                    if r in self.hidden or label_row in self.hidden or not post:
                        if self.value(r, col + 1):
                            self.warn(f"Linha {r} do bloco {ref} oculta ou com posto desconhecido. Confira a omissão.")
                        continue
                    before = len(self.assignments)
                    self.add(r, col + 1, day, "all", "Culto", post)
                    if len(self.assignments) > before:
                        found.add(post)
                if len(found) < 3:
                    self.warn(f"Bloco {ref} sem todos os tipos de posto. Confira a cobertura e os reforços.")


def extract(stream, team, month, sheet_name):
    if team not in TEAMS or not re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", month):
        raise PreviewError("Equipe ou competência inválida. Use AAAA-MM.")
    return Preview(team, month).read(stream, sheet_name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arquivo", type=Path, required=True)
    parser.add_argument("--equipe", choices=TEAMS, required=True)
    parser.add_argument("--mes", required=True, metavar="AAAA-MM")
    parser.add_argument("--aba", required=True)
    args = parser.parse_args()
    if args.arquivo.suffix.lower() != ".xlsx":
        parser.error("Escolha uma planilha XLSX.")
    try:
        with args.arquivo.open("rb") as source:
            preview = extract(source, args.equipe, args.mes, args.aba)
    except PreviewError as error:
        parser.error(str(error))
    except (OSError, InvalidFileException, BadZipFile, KeyError, ValueError, ET.ParseError, StopIteration):
        parser.error("Não foi possível ler o arquivo. Confira o acesso e o formato XLSX.")
    sys.stdout.buffer.write((json.dumps(preview, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
