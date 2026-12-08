from source_quotes import normalize_source_quotes


def test_distinct_values_earliest_tie_and_numeric_boundaries():
    protocol = "First has 60 min and 60 minutes. Second has 60-min and 10 hours. Third has 10 h and 60 minute."
    row = {"source_quote": "not verbatim", "params": {"one": 60, "duplicate": 60, "two": 10}}
    matched = normalize_source_quotes([row], protocol)[0]
    assert matched["source_quote"] == "Second has 60-min and 10 hours."
    assert row["source_quote"] == "not verbatim"
    assert normalize_source_quotes([{"params": {"n": 4}}], "Values 4846 and 9.4.")[0]["source_quote_origin"] is None


def test_whitespace_normalized_verbatim():
    row = {"source_quote": "Wear  10\n hours.", "params": {"n": 10}}
    result = normalize_source_quotes([row], "Wear 10 hours.")[0]
    assert result["source_quote_origin"] == "gemini"
    assert result["source_quote"] == row["source_quote"]
