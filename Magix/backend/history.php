<?php
    require_once("action/HistoricAction.php");
	
	$action = new HistoricAction();
	$data = $action->execute();
	
	echo json_encode($data["result"]);