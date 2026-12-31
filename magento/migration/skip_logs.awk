# Drops the rows (not the tables) of Magento 1's visitor logs, report events, old sessions and
# import batches while the export loads. On a busy store they are a large share of the export, so
# leaving them out saves disk space. The move tool ignores most of them; what it would have moved
# (visitor records and customers' recently viewed or compared products) has little value.
# phpMyAdmin writes each row on its own line and ends each INSERT with ";", so a skip ends there.
skip == 0 && /^INSERT INTO `(log_customer|log_quote|log_summary|log_summary_type|log_url|log_url_info|log_visitor|log_visitor_info|log_visitor_online|report_event|report_viewed_product_index|report_compared_product_index|index_event|index_process_event|core_session|dataflow_batch_export|dataflow_batch_import)`/ {
  skip = 1; dropped++
}
skip == 1 { if ($0 ~ /;[ \t\r]*$/) skip = 0; next }
{ print }
END { printf "Left out %d INSERT statements of log, report and session rows\n", dropped > "/dev/stderr" }
