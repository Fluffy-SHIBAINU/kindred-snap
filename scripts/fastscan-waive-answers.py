"""Write fixtures/fastscan/shared-cases.json: synthetic households and synthetic sheets, each with
the answer Waive's own engine gives. Snap's rules (src/lib/fastScan/rules.ts) are tested against
this file, so the two engines cannot drift apart unnoticed.

Run it against a read-only checkout of the Waive repository, with that repository's own Python
environment (Python 3.12 and its locked dependencies). Nothing here needs a key, the network or a
database: it calls Waive's pure functions and nothing else.

    python scripts/fastscan-waive-answers.py <waive checkout> <waive commit> > fixtures/fastscan/shared-cases.json

Waive's case service (src/waive/cases/service.py) needs a database, so this script repeats the
order the service uses: the Medicaid/QMB check first (rules/coverage.py), then the sheet's own
rules (rules/eligibility.py). Every sheet passes through Waive's ProcedureSheet model, and the file
keeps its eligibility and programs sections dumped in JSON mode, as GET /atlas/<ccn>.json dumps
them, so numbers arrive as Waive writes them. Unlike the route, unset fields are left out rather
than written as null; tests/fastScanRules.test.ts puts the nulls back and expects the same answers.

No Waive sentence is stored: warnings become Snap's codes, reasons keep only their field path and
the synthetic quote, and a band's limit only says whether it has one.
"""

import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1]) / "src"))

from waive.atlas.schema import ProcedureSheet  # noqa: E402
from waive.rules import eligibility as engine  # noqa: E402
from waive.rules.coverage import cost_sharing_protected, cost_sharing_result  # noqa: E402

CHECKED = "2026-12-01"
SOURCE = "synthetic-policy"


def cited(value, quote):
    return {"value": value, "quote": quote, "source_id": SOURCE, "checked_on": CHECKED}


FREE_200 = cited("200", "Synthetic: free care at or below 200% of the poverty guideline.")
TIERS_200_400 = cited(
    [
        {"min_fpl_exclusive": "200", "max_fpl_inclusive": "300", "discount_percent": 75},
        {"min_fpl_exclusive": "300", "max_fpl_inclusive": "400", "discount_percent": 50},
    ],
    "Synthetic: 75% off from 201% to 300%; 50% off from 301% to 400%.",
)
ASSETS = cited(True, "Synthetic: savings and other assets are counted.")
NO_ASSETS = cited(False, "Synthetic: assets are not counted.")

# Synthetic sheets. Each is only the eligibility and programs sections Snap's rules read.
SHEETS = {
    "tiers": {"eligibility": {"free_care_max_fpl": FREE_200, "discount_tiers": TIERS_200_400, "asset_test": NO_ASSETS}},
    "tiers-assets": {"eligibility": {"free_care_max_fpl": FREE_200, "discount_tiers": TIERS_200_400, "asset_test": ASSETS}},
    "gap-bands": {
        "eligibility": {
            "discount_tiers": cited(
                [
                    {"min_fpl_exclusive": "200", "max_fpl_inclusive": "300", "discount_percent": 60},
                    {"min_fpl_exclusive": "350", "max_fpl_inclusive": "400", "discount_percent": 40},
                ],
                "Synthetic: 60% off from 201% to 300%; 40% off from 351% to 400%.",
            )
        }
    },
    "free-then-gap": {
        "eligibility": {
            "free_care_max_fpl": cited("100", "Synthetic: free care at or below 100% of the poverty guideline."),
            "discount_tiers": cited(
                [{"min_fpl_exclusive": "200", "max_fpl_inclusive": "300", "discount_percent": 50}],
                "Synthetic: 50% off from 201% to 300%.",
            ),
        }
    },
    "zero-band": {
        "eligibility": {
            "discount_tiers": cited(
                [
                    {"min_fpl_exclusive": "0", "max_fpl_inclusive": "250", "discount_percent": 80},
                    {"min_fpl_exclusive": "250", "max_fpl_inclusive": "400", "discount_percent": 40},
                ],
                "Synthetic: 80% off from 0% to 250%; 40% off from 251% to 400%.",
            ),
            "free_care_max_fpl": cited("150", "Synthetic: free care at or below 150% of the poverty guideline."),
        }
    },
    "decimal-band": {
        "eligibility": {
            "discount_tiers": cited(
                [
                    {"min_fpl_exclusive": "0", "max_fpl_inclusive": "250.5", "discount_percent": "63.28"},
                    {"min_fpl_exclusive": "250.5", "max_fpl_inclusive": "300", "discount_percent": 25},
                ],
                "Synthetic: 63.28% off up to 250.5%; 25% off from above 250.5% to 300%.",
            )
        }
    },
    "ceiling": {
        "eligibility": {"assistance_ceiling_fpl": cited("300", "Synthetic: help may be given up to 300% of the poverty guideline.")},
        "programs": {"presumptive": cited(["SNAP"], "Synthetic: people enrolled in SNAP qualify without an income check.")},
    },
    "free-and-ceiling": {
        "eligibility": {
            "free_care_max_fpl": FREE_200,
            "assistance_ceiling_fpl": cited("400", "Synthetic: help may be given up to 400% of the poverty guideline."),
        }
    },
    "presumptive-free": {
        "eligibility": {"free_care_max_fpl": cited("250", "Synthetic: free care at or below 250% of the poverty guideline.")},
        "programs": {"presumptive": cited(["SNAP", "WIC"], "Synthetic: SNAP or WIC enrollment qualifies for free care.")},
    },
    "presumptive-only": {
        "programs": {"presumptive": cited(["SNAP"], "Synthetic: SNAP enrollment qualifies for free care.")},
    },
    "residency": {
        "eligibility": {
            "free_care_max_fpl": FREE_200,
            "discount_tiers": TIERS_200_400,
            "asset_test": ASSETS,
            "residency": cited(["MA", "RI"], "Synthetic: the policy covers residents of the two states it serves."),
        }
    },
    "residency-islands": {
        "eligibility": {
            "free_care_max_fpl": FREE_200,
            "residency": cited(["HI"], "Synthetic: the policy covers residents of the state it serves."),
        }
    },
    "gross-charges": {
        "eligibility": {
            "discount_tiers": cited(
                [
                    {"min_fpl_exclusive": "0", "max_fpl_inclusive": "300", "discount_percent": 70, "applies_to": "gross_charges"},
                    {
                        "min_fpl_exclusive": "300",
                        "max_fpl_inclusive": "500",
                        "discount_percent": 30,
                        "condition": "medical bills are more than a quarter of income",
                    },
                ],
                "Synthetic: 70% off gross charges up to 300%; 30% off from 301% to 500% when bills are large.",
            )
        }
    },
    "above-extras": {
        "eligibility": {
            "discount_tiers": cited(
                [{"min_fpl_exclusive": "0", "max_fpl_inclusive": "300", "discount_percent": 60}],
                "Synthetic: 60% off up to 300%.",
            ),
            "bands_without_percent": cited(
                [{"min_fpl_exclusive": "300", "max_fpl_inclusive": "400", "terms": "charged no more than amounts generally billed"}],
                "Synthetic: from 301% to 400%, no more than amounts generally billed.",
            ),
            "medical_hardship": cited(
                {"bills_percent_of_income": "25", "discount_percent": 100},
                "Synthetic: full help when medical bills reach 25% of income.",
            ),
            "patient_share_of_charges": cited(
                {"percent_paid": "27", "max_fpl_inclusive": "500"},
                "Synthetic: the patient pays 27% of charges up to 500%.",
            ),
            "uninsured_discount": cited([{"discount_percent": 40}], "Synthetic: 40% off for patients without insurance."),
        }
    },
    "share-only": {
        "eligibility": {
            "free_care_max_fpl": FREE_200,
            "patient_share_of_charges": cited(
                {"percent_paid": "27", "max_fpl_inclusive": "600"},
                "Synthetic: the patient pays 27% of charges up to 600%.",
            ),
        }
    },
    "insured-excluded": {
        "eligibility": {
            "free_care_max_fpl": FREE_200,
            "discount_tiers": TIERS_200_400,
            "insured_patients_covered": cited(False, "Synthetic: the policy does not cover balances after insurance."),
            "uninsured_discount": cited([{"discount_percent": 35, "care": "all"}], "Synthetic: 35% off for patients without insurance."),
        }
    },
    "no-limits": {"eligibility": {"asset_test": ASSETS}},
}

# (id, sheet, size, yearly income in dollars or None, home state, programs, insured, tags)
# programs and insured are Snap's answers: "medicaid", "qmb", "snap"; True, False or None ("Not sure").
CASES = [
    ("free-below-line", "tiers", 1, "23940", "WA", [], True, ["free"]),
    ("free-at-line", "tiers", 1, "31920", "WA", [], True, ["free", "boundary"]),
    ("free-one-cent-over-rounds-down", "tiers", 1, "31920.01", "WA", [], True, ["free", "boundary", "rounding"]),
    ("tier-just-over-free", "tiers", 1, "31926.38", "WA", [], True, ["discount", "boundary", "rounding"]),
    ("tier-75", "tiers", 1, "37560", "WA", [], None, ["discount"]),
    ("tier-top-exact", "tiers", 1, "63840", "WA", [], None, ["discount", "boundary"]),
    ("above-top-by-a-hair", "tiers", 1, "63841.60", "WA", [], None, ["above_top", "boundary", "rounding"]),
    ("above-top", "tiers", 1, "72000", "WA", [], False, ["above_top"]),
    ("above-top-household-of-three", "tiers", 3, "150000", "OH", [], None, ["above_top"]),
    ("assets-discount", "tiers-assets", 1, "37560", "WA", [], None, ["assets", "discount"]),
    ("assets-free", "tiers-assets", 2, "30000", "WA", [], None, ["assets", "free"]),
    ("assets-above-top", "tiers-assets", 1, "90000", "WA", [], None, ["assets", "above_top"]),
    ("residency-outside", "residency", 1, "30000", "CT", [], None, ["residency", "assets"]),
    ("residency-inside-lowercase", "residency", 1, "30000", "ma", [], None, ["residency", "free", "assets"]),
    ("residency-inside-discount", "residency", 2, "50000", "RI", [], None, ["residency", "discount", "assets"]),
    ("residency-outside-no-income", "residency", 1, None, "NY", [], None, ["residency"]),
    ("residency-hawaii-inside", "residency-islands", 1, "30000", "HI", [], None, ["residency", "hawaii", "free"]),
    ("residency-hawaii-outside-alaska", "residency-islands", 1, "30000", "AK", [], None, ["residency", "alaska"]),
    ("program-medicaid", "tiers", 1, "37560", "WA", ["medicaid"], True, ["programs"]),
    ("program-qmb", "tiers", 1, "72000", "WA", ["qmb"], None, ["programs"]),
    ("program-qmb-and-snap", "presumptive-free", 1, "37560", "WA", ["snap", "qmb"], None, ["programs"]),
    ("program-medicaid-outside-residency", "residency", 1, "30000", "CT", ["medicaid"], None, ["programs", "residency"]),
    ("program-qmb-no-limits-no-income", "no-limits", 1, None, "WA", ["qmb"], None, ["programs", "no_limits"]),
    ("program-snap-presumptive-free", "presumptive-free", 1, "90000", "WA", ["snap"], None, ["programs", "presumptive"]),
    ("program-snap-presumptive-no-income", "presumptive-free", 2, None, "WA", ["snap"], None, ["programs", "presumptive"]),
    ("program-snap-presumptive-ceiling", "ceiling", 1, "90000", "WA", ["snap"], None, ["programs", "presumptive", "ceiling"]),
    ("program-snap-presumptive-only-sheet", "presumptive-only", 1, None, "WA", ["snap"], None, ["programs", "presumptive"]),
    ("program-snap-not-listed", "tiers", 1, "37560", "WA", ["snap"], None, ["programs", "discount"]),
    ("needs-income", "tiers", 1, None, "WA", [], None, ["needs_income"]),
    ("no-limits", "no-limits", 1, "30000", "WA", [], None, ["no_limits", "assets"]),
    ("no-limits-no-income", "no-limits", 1, None, "WA", [], None, ["no_limits", "assets"]),
    ("no-limits-snap-only-sheet-without-snap", "presumptive-only", 1, "30000", "WA", [], None, ["no_limits"]),
    ("gap-below-lowest-band", "gap-bands", 1, "23940", "WA", [], None, ["gap"]),
    ("gap-between-bands", "gap-bands", 1, "51072", "WA", [], None, ["gap"]),
    ("gap-at-exclusive-minimum", "gap-bands", 1, "55860", "WA", [], None, ["gap", "boundary"]),
    ("gap-band-top-exact", "gap-bands", 1, "47880", "WA", [], None, ["discount", "boundary"]),
    ("gap-upper-band", "gap-bands", 1, "60000", "WA", [], None, ["discount"]),
    ("gap-above-top", "gap-bands", 1, "70000", "WA", [], None, ["above_top"]),
    ("gap-free-then-bands", "free-then-gap", 2, "32460", "WA", [], None, ["gap"]),
    ("gap-free-then-bands-free", "free-then-gap", 2, "21640", "WA", [], None, ["free", "boundary"]),
    ("zero-band-no-income", "zero-band", 3, "0", "WA", [], None, ["discount", "boundary"]),
    ("zero-band-before-free", "zero-band", 1, "20000", "WA", [], None, ["discount"]),
    ("decimal-band-at-edge", "decimal-band", 1, "39979.80", "WA", [], None, ["discount", "boundary", "rounding"]),
    ("decimal-band-past-edge", "decimal-band", 1, "39981.40", "WA", [], None, ["discount", "boundary", "rounding"]),
    ("ceiling-under", "ceiling", 1, "40000", "WA", [], None, ["ceiling"]),
    ("ceiling-exact", "ceiling", 1, "47880", "WA", [], None, ["ceiling", "boundary"]),
    ("ceiling-over", "ceiling", 1, "48000", "WA", [], None, ["ceiling", "above_top"]),
    ("free-and-ceiling-between", "free-and-ceiling", 1, "47880", "WA", [], None, ["above_top", "ceiling"]),
    ("free-and-ceiling-over", "free-and-ceiling", 1, "70000", "WA", [], None, ["above_top", "ceiling"]),
    ("gross-charges-insured", "gross-charges", 1, "40000", "WA", [], True, ["discount", "insured"]),
    ("gross-charges-not-sure", "gross-charges", 1, "40000", "WA", [], None, ["discount", "insured"]),
    ("gross-charges-uninsured", "gross-charges", 1, "40000", "WA", [], False, ["discount", "insured"]),
    ("condition-band", "gross-charges", 1, "60000", "WA", [], True, ["discount"]),
    ("above-extras-in-band", "above-extras", 1, "55000", "WA", [], None, ["above_top"]),
    ("above-extras-share-only", "above-extras", 1, "70000", "WA", [], None, ["above_top"]),
    ("above-extras-past-all", "above-extras", 1, "100000", "WA", [], False, ["above_top"]),
    ("share-only-within", "share-only", 1, "60000", "WA", [], None, ["above_top"]),
    ("insured-excluded-insured", "insured-excluded", 1, "37560", "WA", [], True, ["discount", "insured"]),
    ("insured-excluded-uninsured-above", "insured-excluded", 1, "80000", "WA", [], False, ["above_top", "insured"]),
    ("alaska-free", "tiers", 1, "39900", "AK", [], None, ["alaska", "free", "boundary"]),
    ("alaska-same-income-elsewhere", "tiers", 1, "39900", "WA", [], None, ["discount"]),
    ("alaska-lowercase-discount", "tiers", 2, "70000", "ak", [], None, ["alaska", "discount"]),
    ("alaska-above-top", "tiers", 1, "80000", "AK", [], None, ["alaska", "above_top"]),
    ("hawaii-family-of-four", "tiers", 4, "89182.50", "HI", [], None, ["hawaii", "discount"]),
    ("hawaii-same-income-elsewhere", "tiers", 4, "89182.50", "OR", [], None, ["discount"]),
    ("hawaii-large-household", "tiers", 9, "110000", "HI", [], None, ["hawaii", "free"]),
    ("hawaii-above-top", "tiers", 1, "75000", "HI", [], None, ["hawaii", "above_top"]),
]

WAIVE_PROGRAM = {"medicaid": "Medicaid", "qmb": "QMB", "snap": "SNAP"}
WARNING_CODE = {engine.ASSET_WARNING: "assets_counted", engine.INSURED_WARNING: "insured_share_not_reduced"}


def sheet_body(key: str):
    """The sheet as Waive's model, and the sections Snap's rules read as Waive serves them."""
    raw = SHEETS[key]
    full = {
        "hospital": {"ccn": "990000", "name": "Synthetic", "city": "Nowhere", "state": "WA", "zip": "00000", "ownership": "synthetic"},
        "version": 1,
        "status": "published",
        "sources": [{"id": SOURCE, "kind": "hospital_web", "fetched_on": CHECKED, "sha256": "0" * 64}],
        **raw,
    }
    model = ProcedureSheet.model_validate(full)
    dumped = model.model_dump(mode="json", exclude_none=True)
    return model, {"eligibility": dumped["eligibility"], "programs": dumped["programs"]}


def number(value) -> str | None:
    return None if value is None else engine.plain_number(Decimal(value))


def waive_answer(model, size, income, state, programs, insured) -> dict:
    waive_programs = tuple(WAIVE_PROGRAM[p] for p in programs)
    if cost_sharing_protected(waive_programs):
        result = cost_sharing_result()
    else:
        household = engine.Household(
            size=size,
            annual_income=None if income is None else Decimal(income),
            state=state,
            programs=waive_programs,
            insured=insured,
        )
        result = engine.evaluate_eligibility(model, household)
    warnings = []
    for text in result.warnings:
        if text not in WARNING_CODE:
            raise SystemExit(f"Waive gave a warning this script does not know: {text!r}")
        warnings.append(WARNING_CODE[text])
    return {
        "tier": result.tier.value,
        "fpl_percent": None if result.fpl_percent is None else str(result.fpl_percent),
        "discount_percent": number(result.discount_percent),
        "missing_income_limits": "hospital income limits" in result.missing,
        "warnings": warnings,
        # The federal reason quotes Waive's own citation sentence: only its path is kept.
        "evidence": [
            {"path": r.field_path, "quote": None if r.field_path.startswith("federal.") else r.quote}
            for r in result.reasons
        ],
        "limited_band": result.limit is not None,
        "above": result.above if result.tier is engine.Tier.ABOVE_LEVEL else None,
        "upper_limit": number(result.upper_limit),
        "band": None if result.band is None else [number(result.band.min_fpl_exclusive), number(result.band.max_fpl_inclusive)],
        "hardship": result.hardship is not None,
    }


def main() -> None:
    commit = sys.argv[2]
    models = {key: sheet_body(key) for key in SHEETS}
    cases = []
    for case_id, sheet, size, income, state, programs, insured, tags in CASES:
        model, _ = models[sheet]
        cases.append(
            {
                "id": case_id,
                "tags": tags,
                "sheet": sheet,
                "household": {
                    "size": size,
                    "annual_cents": None if income is None else int(Decimal(income) * 100),
                    "state": state,
                    "programs": programs,
                    "insured": insured,
                },
                "waive": waive_answer(model, size, income, state, programs, insured),
            }
        )
    print(
        json.dumps(
            {
                "about": (
                    "Synthetic households and synthetic financial-assistance sheets, each with the answer "
                    "Waive's eligibility engine gives. Written by scripts/fastscan-waive-answers.py; do not "
                    "edit by hand. tests/fastScanRules.test.ts checks Snap's rules against every case."
                ),
                "waive": {
                    "repository": "Fluffy-SHIBAINU/waive-data",
                    "commit": commit,
                    "engine": "src/waive/rules/coverage.py (Medicaid/QMB first), then src/waive/rules/eligibility.py evaluate_eligibility",
                    "generated_on": date.today().isoformat(),
                },
                "sheets": {key: body for key, (_, body) in models.items()},
                "cases": cases,
            },
            indent=1,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
