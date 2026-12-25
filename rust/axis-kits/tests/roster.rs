use axis_kits::roster::ROSTER;

/// Lookup is a binary search, so a row out of order would make a character unknown.
#[test]
fn rows_are_sorted_and_unique() {
    for pair in ROSTER.windows(2) {
        assert!(pair[0].key < pair[1].key, "{} must come before {}", pair[1].key, pair[0].key);
    }
}

#[test]
fn every_row_has_character_data_and_two_different_talent_constellations() {
    for row in ROSTER {
        assert!(axis_data::character(row.key).is_some(), "{} has no stats in axis-data", row.key);
        assert_ne!(row.c3, row.c5, "{}", row.key);
        assert!(row.normal_hit_num > 0, "{}", row.key);
    }
}
